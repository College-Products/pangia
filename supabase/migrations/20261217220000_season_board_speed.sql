-- Faster season board: check which schools the user can see once, not once per order. Same results.
create or replace function app_private.season_board(p_mode text)
returns table (school_id uuid, school_name text, orders bigint, done bigint, units numeric, units_done numeric,
  last_done date, due date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  year_start date := make_date(
    case when extract(month from current_date) >= 7 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end, 7, 1);
  pool text[];
  done_st text[];
  terms text[];
  see_all boolean := app_private.has_cap('directory');
  mine uuid[];
begin
  if not (app_private.has_cap('logs') or app_private.has_cap('inventory') or app_private.user_role() = 'school_admin') then
    raise exception 'Your role cannot open the season board.';
  end if;
  if not see_all then
    mine := array(select s.id from public.schools s where app_private.can_see_school(s.id));
  end if;
  if p_mode = 'fall' then
    pool := array['delivered', 'completed', 'returned']; done_st := array['returned']; terms := array['Fall'];
  elsif p_mode = 'spring' then
    -- Blank terms count toward spring.
    pool := array['delivered', 'completed', 'returned']; done_st := array['returned']; terms := array['Spring', 'Academic year', ''];
  else
    pool := array['processing', 'on-hold', 'delivered', 'completed', 'returned']; done_st := array['delivered', 'completed', 'returned']; terms := null;
  end if;
  return query
  with u as (
    select l.order_id, sum(l.qty) as units
    from public.order_lines l
    join public.orders o on o.id = l.order_id
    where o.placed_on >= year_start and (see_all or o.school_id = any (mine))
      and (terms is null or coalesce(l.term, '') = any (terms))
      and l.product_id is not null and l.product_id <> 'p-unit'
      and l.name !~* 'upgrade|extension|termination|transfer|fee|cleaning|assembl|disassembl|delivery|shipping|coverage|warranty|insurance'
    group by l.order_id
    having sum(l.qty) > 0
  )
  select o.school_id, case when o.school_id is null then coalesce(nullif(o.billing_school, ''), 'School not matched') end,
    count(*), count(*) filter (where o.status = any (done_st)),
    sum(u.units), coalesce(sum(u.units) filter (where o.status = any (done_st)), 0),
    max(o.status_changed_at::date) filter (where o.status = any (done_st)),
    max(case p_mode when 'delivery' then r.fall_move_in when 'spring' then r.spring_move_out end)
  from public.orders o
  join u on u.order_id = o.id
  left join public.school_registered_info r on r.school_id = o.school_id
  where o.placed_on >= year_start and o.status = any (pool)
    -- Campus Managers see only their own schools, like today.
    and (see_all or o.school_id = any (mine))
  group by o.school_id, case when o.school_id is null then coalesce(nullif(o.billing_school, ''), 'School not matched') end;
end;
$$;
