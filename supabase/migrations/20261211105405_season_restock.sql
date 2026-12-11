-- Season board and Restock planner, worked out from the synced orders (buildSeason_ and
-- buildRestock_ in Code.gs). Inventory and Logs roles can't read orders, so both run with
-- extra rights, check the role first, and return only totals per school (and product).

-- Orders from the old website, for the Restock planner's last-season numbers (the Old Site Sales tab).
create table public.old_site_sales (
  id bigint generated always as identity primary key,
  month date not null,
  school_name text not null check (char_length(school_name) <= 200),
  school_id uuid references public.schools (id) on delete set null,
  product text not null check (char_length(product) <= 200),
  term text check (char_length(term) <= 40),
  qty numeric not null default 0
);
alter table public.old_site_sales enable row level security;
-- No one reads it directly: only the Restock function below uses it.
revoke all on public.old_site_sales from anon, authenticated;

-- ------------------------------------------------------------------
-- Season board. mode: delivery, fall or spring.
-- ------------------------------------------------------------------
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
begin
  if not (app_private.has_cap('logs') or app_private.has_cap('inventory')) then
    raise exception 'Your role cannot open the season board.';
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
    where o.placed_on >= year_start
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
    and (app_private.has_cap('directory') or app_private.can_see_school(o.school_id))
  group by o.school_id, case when o.school_id is null then coalesce(nullif(o.billing_school, ''), 'School not matched') end;
end;
$$;

-- Orders finished per day over the last 3 weeks, for the board's sparkline.
create or replace function app_private.season_days(p_mode text)
returns table (day date, n bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  year_start date := make_date(
    case when extract(month from current_date) >= 7 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end, 7, 1);
  done_st text[] := case when p_mode in ('fall', 'spring') then array['returned'] else array['delivered', 'completed', 'returned'] end;
  terms text[] := case p_mode when 'fall' then array['Fall'] when 'spring' then array['Spring', 'Academic year', ''] end;
begin
  if not (app_private.has_cap('logs') or app_private.has_cap('inventory')) then
    raise exception 'Your role cannot open the season board.';
  end if;
  return query
  select o.status_changed_at::date, count(*)
  from public.orders o
  where o.placed_on >= year_start and o.status = any (done_st)
    and o.status_changed_at >= current_date - 20
    and exists (
      select 1 from public.order_lines l where l.order_id = o.id and l.qty > 0
        and (terms is null or coalesce(l.term, '') = any (terms))
        and l.product_id is not null and l.product_id <> 'p-unit'
        and l.name !~* 'upgrade|extension|termination|transfer|fee|cleaning|assembl|disassembl|delivery|shipping|coverage|warranty|insurance')
  group by 1;
end;
$$;

-- ------------------------------------------------------------------
-- Restock planner: units per school, product, season and term.
-- A season starts March 1 (a Fall rental ordered in Jan or Feb is next season).
-- Old website orders count only for months the web store has nothing for that school.
-- ------------------------------------------------------------------
create or replace function app_private.restock_units()
returns table (school_id uuid, school_name text, product_id text, season int, term text, purchase boolean, qty numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  y int := case when extract(month from current_date) >= 3 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end;
begin
  if not app_private.has_cap('inventory') then
    raise exception 'Your role cannot open the restock planner.';
  end if;
  return query
  with woo as (
    select o.school_id, coalesce(nullif(o.billing_school, ''), '') as school_name, o.placed_on as day, l.product_id, coalesce(l.term, '') as term, l.name, l.qty
    from public.orders o
    join public.order_lines l on l.order_id = o.id
    where o.status in ('processing', 'on-hold', 'delivered', 'completed', 'returned')
      and o.placed_on >= make_date(y - 2, 1, 1)
  ), woo_months as (
    select distinct w.school_id, w.school_name, date_trunc('month', w.day)::date as m from woo w
  ), old as (
    select s.school_id, s.school_name, s.month as day, p.id as product_id, coalesce(s.term, '') as term, s.product as name, s.qty
    from public.old_site_sales s
    left join lateral (
      select pr.id from public.products pr
      where lower(s.product) like '%' || lower(pr.name) || '%'
         or exists (select 1 from unnest(pr.aliases) a where length(a) > 0 and (' ' || lower(s.product) || ' ') like '% ' || lower(a) || ' %')
      order by greatest(length(pr.name), coalesce((select max(length(a)) from unnest(pr.aliases) a where (' ' || lower(s.product) || ' ') like '% ' || lower(a) || ' %'), 0)) desc
      limit 1
    ) p on true
    where s.month >= make_date(y - 2, 1, 1)
      and not exists (select 1 from woo_months wm where date_trunc('month', s.month)::date = wm.m
        and ((s.school_id is not null and wm.school_id = s.school_id) or lower(wm.school_name) = lower(s.school_name)))
  ), all_lines as (
    select * from woo union all select * from old
  ), seasoned as (
    select a.*, case when extract(month from a.day) >= 3 or a.term = 'Fall' then extract(year from a.day)::int else extract(year from a.day)::int - 1 end as season
    from all_lines a
    where (a.school_id is not null or a.school_name <> '')
      and a.product_id is not null and a.product_id <> 'p-unit'
      -- Loft configurations are a setup service on the school's own beds, not units to buy.
      and a.name !~* 'upgrade|extension|termination|transfer|fee|cleaning|assembl|disassembl|delivery|shipping|coverage|warranty|insurance|configuration'
  )
  select s.school_id, case when s.school_id is null then s.school_name end, s.product_id, s.season,
    s.term, (s.term = 'Purchase' or s.name ~* 'purchase'), sum(s.qty)
  from seasoned s
  where s.season in (y, y - 1)
  group by 1, 2, 3, 4, 5, 6;
end;
$$;

revoke all on function app_private.season_board(text), app_private.season_days(text), app_private.restock_units() from public, anon;
grant execute on function app_private.season_board(text), app_private.season_days(text), app_private.restock_units() to authenticated;

create or replace function public.season_board(p_mode text)
returns table (school_id uuid, school_name text, orders bigint, done bigint, units numeric, units_done numeric, last_done date, due date)
language sql stable security invoker set search_path = ''
as $$ select * from app_private.season_board(p_mode); $$;

create or replace function public.season_days(p_mode text)
returns table (day date, n bigint)
language sql stable security invoker set search_path = ''
as $$ select * from app_private.season_days(p_mode); $$;

create or replace function public.restock_units()
returns table (school_id uuid, school_name text, product_id text, season int, term text, purchase boolean, qty numeric)
language sql stable security invoker set search_path = ''
as $$ select * from app_private.restock_units(); $$;

revoke all on function public.season_board(text), public.season_days(text), public.restock_units() from public, anon;
grant execute on function public.season_board(text), public.season_days(text), public.restock_units() to authenticated;
