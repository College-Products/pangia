-- School portal: active rentals (orders only, no student details), monthly rentals for the dashboard,
-- and the school's Campus Managers with contact info. Plus a phone number for each person in Pangia.

alter table public.profiles add column phone text not null default ''
  check (char_length(phone) <= 40 and phone ~ '^[0-9+()., x-]*$');

-- Seasons run March to February: spring orders for the fall count toward that fall.
create or replace function app_private.portal_details(p_school uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ok as (
    select 1 where app_private.user_role() in ('school_admin', 'manager') and app_private.can_see_school(p_school)
  ), season as (
    select make_date(case when extract(month from current_date) >= 3 then extract(year from current_date)::int
                          else extract(year from current_date)::int - 1 end, 3, 1) as start
  ), units as (
    -- Physical rental units only, like the season board.
    select l.order_id, l.name, l.qty, coalesce(l.term, '') as term, l.line_no
    from public.order_lines l
    join public.orders o on o.id = l.order_id
    where o.school_id = p_school and l.qty > 0
      and l.product_id is not null and l.product_id <> 'p-unit'
      and l.name !~* 'upgrade|extension|termination|transfer|fee|cleaning|assembl|disassembl|delivery|shipping|coverage|warranty|insurance'
  ), rentals as (
    select o.id, o.number, o.placed_on, o.status, o.status_changed_at
    from public.orders o, season
    where o.school_id = p_school and o.placed_on >= season.start
      and o.status in ('processing', 'on-hold', 'delivered', 'completed')
      and exists (select 1 from units u where u.order_id = o.id)
  ), monthly as (
    select case when o.placed_on >= season.start then 'this' else 'last' end as which,
      (((extract(year from o.placed_on)::int * 12 + extract(month from o.placed_on)::int) - (extract(year from season.start)::int * 12 + 3)) % 12 + 12) % 12 as m,
      count(*) as n
    from public.orders o, season
    where o.school_id = p_school and o.placed_on >= (season.start - interval '1 year')::date
      and o.status <> 'refunded'
      and exists (select 1 from units u where u.order_id = o.id)
    group by 1, 2
  )
  select case when not exists (select 1 from ok) then null else jsonb_build_object(
    'seasonStart', (select start from season),
    'rentals', coalesce((select jsonb_agg(jsonb_build_object(
        'number', r.number, 'placed', r.placed_on, 'status', r.status, 'statusAt', r.status_changed_at,
        'lines', (select jsonb_agg(jsonb_build_object('name', u.name, 'qty', u.qty, 'term', u.term) order by u.line_no) from units u where u.order_id = r.id))
      order by r.placed_on desc, r.number desc) from rentals r), '[]'::jsonb),
    'monthly', jsonb_build_object(
      'this', (select jsonb_agg(coalesce((select n from monthly x where x.which = 'this' and x.m = g), 0) order by g) from generate_series(0, 11) g),
      'last', (select jsonb_agg(coalesce((select n from monthly x where x.which = 'last' and x.m = g), 0) order by g) from generate_series(0, 11) g)),
    'campusManagers', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(nullif(p.full_name, ''), p.email), 'email', p.email, 'phone', p.phone) order by p.full_name)
      from public.profiles p join public.profile_schools ps on ps.profile_id = p.id
      where ps.school_id = p_school and p.role = 'campus_manager' and p.status = 'active'), '[]'::jsonb)
  ) end
$$;
revoke all on function app_private.portal_details(uuid) from public, anon;
grant execute on function app_private.portal_details(uuid) to authenticated;

create or replace function public.portal_details(p_school uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.portal_details(p_school) $$;
revoke all on function public.portal_details(uuid) from public, anon;
grant execute on function public.portal_details(uuid) to authenticated;
