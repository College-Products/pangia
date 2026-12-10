-- WooCommerce orders (the Sales Orders and Sales Lines tabs), filled by the sync-orders server function.
-- Only what Pangia's numbers need is kept. No names, addresses, phone numbers or emails:
-- customer_key is a keyed hash of the billing email, used only to find the school for
-- extensions and transfers, and no app user can read it.

create table public.orders (
  id bigint primary key,                       -- WooCommerce order id
  number text,
  placed_on date not null,                     -- date paid, or date created
  status text not null,
  school_id uuid references public.schools (id) on delete set null,
  woo_university_id text,
  billing_school text,                         -- the school name typed at checkout, for matching
  items_net numeric(12, 2) not null default 0,
  taxable_net numeric(12, 2) not null default 0,
  shipping numeric(12, 2) not null default 0,
  other_fees numeric(12, 2) not null default 0,
  processing_fee numeric(12, 2) not null default 0,
  discount numeric(12, 2) not null default 0,
  tax numeric(12, 2) not null default 0,
  tax_rate numeric(6, 3),
  total numeric(12, 2) not null default 0,
  refunded numeric(12, 2) not null default 0,
  refunded_tax numeric(12, 2) not null default 0,
  status_changed_at timestamptz,               -- WooCommerce date modified
  customer_key text,
  synced_at timestamptz not null default now()
);
create index orders_school_placed on public.orders (school_id, placed_on);
create index orders_placed on public.orders (placed_on);
create index orders_customer on public.orders (customer_key) where customer_key is not null;

create table public.order_lines (
  order_id bigint not null references public.orders (id) on delete cascade,
  line_no int not null,
  name text not null,                          -- product or fee name as sold
  product_id text references public.products (id) on delete set null,  -- matched from the name and its aliases
  qty numeric(10, 2) not null default 0,
  net numeric(12, 2) not null default 0,
  tax numeric(12, 2) not null default 0,
  term text check (term in ('Fall', 'Spring', 'Academic year', 'Summer', 'Purchase')),
  primary key (order_id, line_no)
);
create index order_lines_product on public.order_lines (product_id);

-- Where the sync is up to. Only the server function reads and writes it.
create table app_private.sync_state (
  name text primary key,
  value jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------
-- Row-level security: Finance and Managers for now. Inventory, the Season board and
-- the Restock planner will get totals through their own functions when they move.
-- ------------------------------------------------------------------
alter table public.orders enable row level security;
alter table public.order_lines enable row level security;

create policy "orders: finance reads" on public.orders for select to authenticated
  using ((select app_private.has_cap('finance')));
create policy "order_lines: finance reads" on public.order_lines for select to authenticated
  using ((select app_private.has_cap('finance')));

-- Every column except customer_key.
grant select (id, number, placed_on, status, school_id, woo_university_id, billing_school, items_net, taxable_net, shipping,
  other_fees, processing_fee, discount, tax, tax_rate, total, refunded, refunded_tax, status_changed_at, synced_at)
  on public.orders to authenticated;
grant select on public.order_lines to authenticated;
revoke all on public.orders, public.order_lines from anon;

-- The server function signs in as service_role, which this project does not give table access by default.
grant select, insert, update, delete on public.orders, public.order_lines to service_role;
grant select (id, name, aliases, active) on public.products to service_role;
grant select (id, name, name_key, woo_university_id) on public.schools to service_role;
grant select on public.school_aliases to service_role;

-- The sync state lives in a schema the API doesn't show, so the server function reaches it through these two.
create or replace function public.sync_state_get(p_name text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select value from app_private.sync_state where name = p_name), '{}'::jsonb);
$$;
create or replace function public.sync_state_set(p_name text, p_value jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into app_private.sync_state (name, value, updated_at) values (p_name, p_value, now())
  on conflict (name) do update set value = excluded.value, updated_at = now();
$$;
revoke all on function public.sync_state_get(text), public.sync_state_set(text, jsonb) from public, anon, authenticated;
grant execute on function public.sync_state_get(text), public.sync_state_set(text, jsonb) to service_role;

-- Extensions and transfers carry no school: use the same customer's latest order that has one
-- (the byEmail step in syncSalesRun_).
create or replace function public.fill_order_schools()
returns integer
language sql
security invoker
set search_path = ''
as $$
  with known as (
    select distinct on (customer_key) customer_key, school_id, woo_university_id
    from public.orders
    where school_id is not null and customer_key is not null
    order by customer_key, placed_on desc, id desc
  ), filled as (
    update public.orders o
    set school_id = k.school_id, woo_university_id = coalesce(o.woo_university_id, k.woo_university_id)
    from known k
    where o.school_id is null and o.customer_key = k.customer_key
    returning 1
  )
  select count(*)::integer from filled;
$$;
revoke all on function public.fill_order_schools() from public, anon, authenticated;
grant execute on function public.fill_order_schools() to service_role;

-- Every 10 minutes, the scheduler calls sync-orders with the shared secret from Vault.
create or replace function app_private.call_sync_orders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'sync_orders_secret';
  if secret is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://qqjsaqcgaxmwivswkxdp.supabase.co/functions/v1/sync-orders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-pangia-secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
end;
$$;
revoke all on function app_private.call_sync_orders() from public, anon, authenticated;

select cron.schedule('sync-orders', '*/10 * * * *', 'select app_private.call_sync_orders()');
