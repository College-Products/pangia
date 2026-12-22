-- Who each rental is for, so the school portal can show student, hall and room (Nihaal's request, Dec 22, 2026).
-- Kept apart from orders and locked: only the portal's own function reads it. This season's orders only (from March 1).
create table public.order_people (
  order_id bigint primary key references public.orders (id) on delete cascade,
  student_name text not null default '',
  hall text not null default '',
  room text not null default ''
);
alter table public.order_people enable row level security;
revoke all on public.order_people from public, anon, authenticated;
grant select, insert, update, delete on public.order_people to service_role;

-- What was chosen with each item: upgrades (Shelf, Ladder) and the coverage option (Insurance, 3-in-1 Bundle...).
alter table public.order_lines add column upgrades text not null default '';
alter table public.order_lines add column services text not null default '';

-- Student details from past seasons are removed every week.
create or replace function app_private.trim_order_people()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.order_people p using public.orders o
   where o.id = p.order_id and o.placed_on < make_date(case when extract(month from current_date) >= 3 then extract(year from current_date)::int
                                                            else extract(year from current_date)::int - 1 end, 3, 1)
$$;
revoke all on function app_private.trim_order_people() from public, anon, authenticated;
select cron.schedule('trim-order-people', '20 7 * * 1', $$select app_private.trim_order_people()$$);
