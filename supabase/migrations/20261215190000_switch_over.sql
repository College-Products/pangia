-- Switch-over: the last data the page still read from Google Sheets.
-- App links, school pricing, dorms and data flags, and rental stock for every role.

-- 1. Sidebar app links. Signed-in staff only, never School Admins.
create table public.app_links (
  id smallint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 80),
  url text not null check (url ~ '^https://'),
  icon text not null default 'ext',
  roles text[] not null default '{*}',
  sort smallint not null default 0,
  kind text not null default 'app' check (kind in ('app', 'dashboard'))
);
alter table public.app_links enable row level security;
create policy "Staff read their app links" on public.app_links
  for select to authenticated
  using ((select app_private.user_role()) is not null and (select app_private.user_role()) <> 'school_admin'
    and ('*' = any (roles) or (select app_private.user_role())::text = any (roles)));
grant select on public.app_links to authenticated;

insert into public.app_links (name, url, icon, roles, sort, kind) values
  ('Collections app', 'https://collegeproducts.com/collections-app', 'collection', '{*}', 1, 'app'),
  ('CM Logs app', 'https://collegeproducts.com/cm-app', 'cm', '{*}', 2, 'app'),
  ('Website admin', 'https://collegeproducts.com/wp-admin', 'globe', '{manager}', 3, 'app'),
  ('Inventory dashboard', 'https://script.google.com/macros/s/AKfycbwetFC6V20FhFwiVp20gGoD-oMQBZVgTblnIFCaw08ZwgtEL6gt4MsHa3PMXQjv1z_o/exec', 'ext', '{manager}', 4, 'dashboard');

-- 2. Pricing per school (Pricing tab). Roles with the pricing cap, for schools they can see.
create table public.school_pricing (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools (id) on delete cascade,
  product text not null check (char_length(product) between 1 and 200),
  regular numeric(10, 2),
  early_bird numeric(10, 2),
  notes text not null default '' check (char_length(notes) <= 500),
  sort smallint not null default 0
);
create index school_pricing_school on public.school_pricing (school_id);
alter table public.school_pricing enable row level security;
create policy "Read pricing in scope" on public.school_pricing
  for select to authenticated
  using ((select app_private.has_cap('pricing')) and (select app_private.can_see_school(school_id)));
grant select on public.school_pricing to authenticated;

-- 3. Dorms per school (Dorms tab). Anyone who can see the school.
create table public.school_dorms (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  sort smallint not null default 0
);
create index school_dorms_school on public.school_dorms (school_id);
alter table public.school_dorms enable row level security;
create policy "Read dorms in scope" on public.school_dorms
  for select to authenticated
  using ((select app_private.can_see_school(school_id)));
grant select on public.school_dorms to authenticated;

-- 4. Data flags per school (Data Flags tab). Managers only.
create table public.school_flags (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools (id) on delete cascade,
  area text not null default '' check (char_length(area) <= 200),
  issue text not null default '' check (char_length(issue) <= 1000),
  action text not null default '' check (char_length(action) <= 1000)
);
create index school_flags_school on public.school_flags (school_id);
alter table public.school_flags enable row level security;
create policy "Managers read flags" on public.school_flags
  for select to authenticated
  using ((select app_private.is_manager()));
grant select on public.school_flags to authenticated;

-- 5. Rental stock: every role may call it. Without Inventory access, only rows for schools they can see.
create or replace function app_private.school_stock()
returns table (school_id uuid, school_name text, category text, ordered numeric, in_stock numeric, has_stock boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if app_private.user_role() is null then
    raise exception 'Sign in to see stock.';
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
  left join stocked k on k.school_id = coalesce(o.school_id, s.school_id)
  where app_private.has_cap('inventory') or app_private.can_see_school(coalesce(o.school_id, s.school_id));
end;
$$;
