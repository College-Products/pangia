-- Inventory: the shipments log (the Shipments tab) and rental units out with students
-- (the Rental Moves tab, now worked out from the synced orders instead of stored).
--
-- Locations are kept as text, like the Sheet:
--   wh:<storage id>    a warehouse or storage spot (storage_locations.id)
--   school:<name>      units placed at a school that College Products still owns
--   sold:<name>        sold to that school
--   rentals            rental stock for a school with no storage set
--   supplier, scrap    where units come from and go when written off

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  ship_date date not null,
  type text not null check (type in ('Shipment', 'Pickup', 'Transfer', 'Received', 'Sale', 'Count', 'Write-off')),
  product_id text not null references public.products (id),
  qty integer not null check (qty >= 0),
  from_loc text check (char_length(from_loc) <= 240),
  to_loc text not null check (char_length(to_loc) <= 240),
  ref text check (char_length(ref) <= 80),
  notes text check (char_length(notes) <= 400),
  source text not null default 'Pangia' check (char_length(source) <= 40),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text,
  check (type = 'Count' or (from_loc is not null and from_loc <> to_loc)),
  check (qty > 0 or type = 'Count')
);
create index on public.shipments (ship_date);

alter table public.shipments enable row level security;

create policy "shipments: inventory reads" on public.shipments for select to authenticated
  using ((select app_private.has_cap('inventory')));
create policy "shipments: editors insert" on public.shipments for insert to authenticated
  with check ((select app_private.has_cap('inventory.edit')));
create policy "shipments: editors update" on public.shipments for update to authenticated
  using ((select app_private.has_cap('inventory.edit'))) with check ((select app_private.has_cap('inventory.edit')));
-- Removing a wrong entry, like the Remove button today.
create policy "shipments: editors delete" on public.shipments for delete to authenticated
  using ((select app_private.has_cap('inventory.edit')));

grant select, insert, update, delete on public.shipments to authenticated;
revoke all on public.shipments from anon;

-- ------------------------------------------------------------------
-- Rental units out with students this school year (buildRentalMoves_ in Code.gs):
-- a Delivered order puts its units at the school, a Returned one takes them back.
-- Units come out of (and go back to) the school's own storage when it has one.
-- Inventory roles can't read orders, so this runs with extra rights, checks the
-- inventory cap first, and returns only daily totals per school and product.
-- ------------------------------------------------------------------
create or replace function app_private.inventory_rental_moves()
returns table (day date, type text, home text, school_id uuid, product_id text, qty numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  year_start date := make_date(
    case when extract(month from current_date) >= 7 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end, 7, 1);
begin
  if not app_private.has_cap('inventory') then
    raise exception 'Your role cannot open Inventory.';
  end if;
  return query
  with home as (
    select distinct on (s.school_id) s.school_id, 'wh:' || s.id::text as loc
    from public.storage_locations s
    where s.status = 'Active'
    order by s.school_id, s.created_at
  ), units as (
    select o.status, o.placed_on, coalesce(o.status_changed_at::date, o.placed_on) as changed, o.school_id, l.product_id, l.qty,
      coalesce(h.loc, 'rentals') as home
    from public.orders o
    join public.order_lines l on l.order_id = o.id
    left join home h on h.school_id = o.school_id
    where o.status in ('delivered', 'returned')
      and o.placed_on >= year_start
      and o.school_id is not null
      and l.product_id is not null and l.product_id <> 'p-unit'
      and l.qty > 0
      and l.name !~* 'upgrade|extension|termination|transfer|fee|cleaning|assembl|disassembl|delivery|shipping|coverage|warranty|insurance'
  ), moves as (
    select u.changed as day, 'Shipment' as type, u.home, u.school_id, u.product_id, u.qty from units u where u.status = 'delivered'
    union all
    select u.placed_on, 'Shipment', u.home, u.school_id, u.product_id, u.qty from units u where u.status = 'returned'
    union all
    select u.changed, 'Pickup', u.home, u.school_id, u.product_id, u.qty from units u where u.status = 'returned'
  )
  select m.day, m.type, m.home, m.school_id, m.product_id, sum(m.qty)
  from moves m
  group by m.day, m.type, m.home, m.school_id, m.product_id;
end;
$$;
revoke all on function app_private.inventory_rental_moves() from public, anon;
grant execute on function app_private.inventory_rental_moves() to authenticated;

create or replace function public.inventory_rental_moves()
returns table (day date, type text, home text, school_id uuid, product_id text, qty numeric)
language sql
stable
security invoker
set search_path = ''
as $$ select * from app_private.inventory_rental_moves(); $$;
revoke all on function public.inventory_rental_moves() from public, anon;
grant execute on function public.inventory_rental_moves() to authenticated;
