-- Rental stock at each school, read straight from WooCommerce (the "College Products Inventory
-- Sync" sheet, which this replaces). Same rules as that sheet's script:
--   In stock  = each school's rental quantity on the store's published products,
--               except Shelf and Ladder, which are counted by hand (addon_stock).
--   Ordered   = Processing and Completed web orders since Jan 1, 2026, grouped into
--               MicroChill Combo, Fridge/Freezer, Loft Kit, Safe, Microwave, Shelf, Ladder,
--               Loft Configuration and Other. Bundles count toward each product they name.

-- What the order sync now also keeps for each order line: the store product it was, and any
-- Shelf or Ladder upgrade chosen with it.
alter table public.order_lines add column woo_product_id bigint;
alter table public.order_lines add column addons text[];

-- The store's products, read by the sync. No prices or customer data.
create table public.woo_products (
  id bigint primary key,
  name text not null,
  sku text not null default '',
  status text not null,
  categories text[] not null default '{}',
  synced_at timestamptz not null default now()
);

-- Each school's rental quantity per store product.
create table public.woo_school_stock (
  product_id bigint not null references public.woo_products (id) on delete cascade,
  university_id text not null,
  university_name text,
  school_id uuid references public.schools (id) on delete set null,
  rental_qty integer not null default 0,
  synced_at timestamptz not null default now(),
  primary key (product_id, university_id)
);

-- Shelf and Ladder counts, kept by hand (the Manual Addon Stock tab).
create table public.addon_stock (
  school_id uuid primary key references public.schools (id) on delete cascade,
  shelf integer check (shelf >= 0),
  ladder integer check (ladder >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

alter table public.woo_products enable row level security;
alter table public.woo_school_stock enable row level security;
alter table public.addon_stock enable row level security;

create policy "woo products: inventory reads" on public.woo_products for select to authenticated
  using ((select app_private.has_cap('inventory')));
create policy "woo school stock: inventory reads" on public.woo_school_stock for select to authenticated
  using ((select app_private.has_cap('inventory')));
create policy "addon stock: inventory reads" on public.addon_stock for select to authenticated
  using ((select app_private.has_cap('inventory')));
create policy "addon stock: editors insert" on public.addon_stock for insert to authenticated
  with check ((select app_private.has_cap('inventory.edit')));
create policy "addon stock: editors update" on public.addon_stock for update to authenticated
  using ((select app_private.has_cap('inventory.edit'))) with check ((select app_private.has_cap('inventory.edit')));

revoke all on public.woo_products, public.woo_school_stock, public.addon_stock from anon;
grant select on public.woo_products, public.woo_school_stock to authenticated;
grant select, insert, update on public.addon_stock to authenticated;

-- The sync function writes the store data and the two new line columns.
grant select, insert, update, delete on public.woo_products, public.woo_school_stock to service_role;
grant insert (woo_product_id, addons) on public.order_lines to service_role;

-- ------------------------------------------------------------------
-- categorizeProduct and categorizeByNameFallback from the sheet's script.
-- ------------------------------------------------------------------
create or replace function app_private.stock_categories(p_sku text, p_name text, p_cats text[])
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  sku text := coalesce(p_sku, '');
  nm text := coalesce(p_name, '');
  out text[] := '{}';
begin
  if sku like 'CP-LOFT-SHELF%' then return array['Shelf']; end if;
  if sku like 'CP-LOFT-LADDER%' then return array['Ladder']; end if;
  if nm ~* 'loft\s*config' then return array['Loft Configuration']; end if;
  if 'Default Post Purchase Service' = any (coalesce(p_cats, '{}'))
     or nm like 'Service:%' or nm like 'Upgrade:%' or nm like 'Z Class%' or nm like '%(Purchase)%' then
    return '{}';
  end if;
  if nm like '%All-in-1 Package%' or 'Super Combo' = any (coalesce(p_cats, '{}')) then
    if nm ~* 'loft config' then out := out || 'Loft Configuration'; elsif nm ~* 'loft' then out := out || 'Loft Kit'; end if;
    if nm ~* 'microchill' then out := out || 'MicroChill Combo'; end if;
    if nm ~* 'safe' then out := out || 'Safe'; end if;
    if nm ~* 'fridge' then out := out || 'Fridge/Freezer'; end if;
    if nm ~* 'microwave' then out := out || 'Microwave'; end if;
    return case when cardinality(out) > 0 then out else array['Bundle (unclassified)'] end;
  end if;
  if sku like 'CP-LOFT-KIT%' or sku like 'CP-JR-LOFT%' or sku like 'CP-LOFT%' then return array['Loft Kit']; end if;
  if sku like 'CP-MCC%' then return array['MicroChill Combo']; end if;
  if sku like 'CP-MCFO%' then return array['Fridge/Freezer']; end if;
  if sku like 'CP-SAFE%' then return array['Safe']; end if;
  if nm ~* 'microwave' then return array['Microwave']; end if;
  return array['Other'];
end;
$$;

create or replace function app_private.stock_categories_by_name(p_name text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_name ~* 'loft\s*config' then array['Loft Configuration']
    when p_name ~* 'loft' then array['Loft Kit']
    when p_name ~* 'microchill' then array['MicroChill Combo']
    when p_name ~* 'safe' then array['Safe']
    when p_name ~* 'fridge' then array['Fridge/Freezer']
    when p_name ~* 'microwave' then array['Microwave']
    else array['Other'] end;
$$;

-- ------------------------------------------------------------------
-- Ordered and in-stock per school and product group. Totals only.
-- in_stock is null when the school has no stock listed for that group.
-- has_stock says whether the school has stock listed for anything at all.
-- ------------------------------------------------------------------
create or replace function app_private.school_stock()
returns table (school_id uuid, school_name text, category text, ordered numeric, in_stock numeric, has_stock boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_cap('inventory') then
    raise exception 'Your role cannot open Inventory.';
  end if;
  return query
  with lines as (
    select o.school_id, case when o.school_id is null then nullif(o.billing_school, '') end as school_name, l.qty,
      -- Products no longer published fall back to their name, like the sheet's script.
      case when p.id is null then app_private.stock_categories_by_name(l.name)
        else app_private.stock_categories(p.sku, p.name, p.categories) end as cats,
      coalesce(l.addons, '{}') as addons
    from public.orders o
    join public.order_lines l on l.order_id = o.id
    left join public.woo_products p on p.id = l.woo_product_id and p.status = 'publish'
    where o.placed_on >= date '2026-01-01' and o.status in ('processing', 'completed')
      and l.woo_product_id is not null
  ), ordered as (
    select x.school_id, x.school_name, c as category, sum(x.qty) as qty
    from lines x, unnest(x.cats) c
    where x.school_id is not null or x.school_name is not null
    group by 1, 2, 3
    union all
    select x.school_id, x.school_name, a, sum(x.qty)
    from lines x, unnest(x.addons) a
    where x.school_id is not null or x.school_name is not null
    group by 1, 2, 3
  ), ordered_sum as (
    select o.school_id, o.school_name, o.category, sum(o.qty) as qty from ordered o group by 1, 2, 3
  ), live as (
    select s.school_id, c as category, sum(s.rental_qty) as qty
    from public.woo_school_stock s
    join public.woo_products p on p.id = s.product_id and p.status = 'publish'
    cross join lateral unnest(app_private.stock_categories(p.sku, p.name, p.categories)) c
    where s.school_id is not null
      and not (p.name like '%All-in-1 Package%' or 'Super Combo' = any (p.categories))
    group by 1, 2
  ), manual as (
    select a.school_id, 'Shelf' as category, a.shelf::numeric as qty from public.addon_stock a where a.shelf is not null
    union all
    select a.school_id, 'Ladder', a.ladder::numeric from public.addon_stock a where a.ladder is not null
  ), stock as (
    -- Hand counts replace the store's number for that school and product.
    select l.school_id, l.category, l.qty from live l
    where not exists (select 1 from manual m where m.school_id = l.school_id and m.category = l.category)
    union all
    select m.school_id, m.category, m.qty from manual m
  ), stocked as (
    select distinct s.school_id from stock s
  )
  select coalesce(o.school_id, s.school_id), o.school_name, coalesce(o.category, s.category),
    coalesce(o.qty, 0), s.qty, (k.school_id is not null)
  from ordered_sum o
  full join stock s on s.school_id = o.school_id and s.category = o.category
  left join stocked k on k.school_id = coalesce(o.school_id, s.school_id);
end;
$$;
revoke all on function app_private.school_stock() from public, anon;
grant execute on function app_private.school_stock() to authenticated;

create or replace function public.school_stock()
returns table (school_id uuid, school_name text, category text, ordered numeric, in_stock numeric, has_stock boolean)
language sql stable security invoker set search_path = ''
as $$ select * from app_private.school_stock(); $$;
revoke all on function public.school_stock() from public, anon;
grant execute on function public.school_stock() to authenticated;
