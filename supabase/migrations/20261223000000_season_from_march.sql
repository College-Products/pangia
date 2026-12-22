-- Season totals started on July 1, so orders placed in spring for the coming school year were left out (Nihaal, Dec 22, 2026).
-- A school year's rentals are now the orders placed from March 1 to the end of February, except that Spring and Summer
-- terms ordered from March to June still belong to the school year that is ending.
create function app_private.in_school_year(p_placed date, p_term text)
returns boolean
language sql
stable
set search_path = ''
as $$
  with y as (
    select case when extract(month from current_date) >= 7 then extract(year from current_date)::int
                else extract(year from current_date)::int - 1 end as n
  )
  select case when coalesce(p_term, '') in ('Spring', 'Summer')
    then p_placed >= make_date(y.n, 7, 1)
    else p_placed >= make_date(y.n, 3, 1) and p_placed < make_date(y.n + 1, 3, 1) end
  from y
$$;
revoke all on function app_private.in_school_year(date, text) from public, anon, authenticated;

do $do$
declare d text; n int;
begin
  d := pg_get_functiondef('app_private.season_board(text)'::regprocedure);
  n := (length(d) - length(replace(d, 'o.placed_on >= year_start', ''))) / length('o.placed_on >= year_start');
  if n <> 2 or position('where o.placed_on >= year_start and (see_all' in d) = 0 then raise exception 'season_board has changed'; end if;
  d := replace(d, 'where o.placed_on >= year_start and (see_all', 'where app_private.in_school_year(o.placed_on, l.term) and (see_all');
  -- The lines already pick the right orders, so the second date check goes.
  d := replace(d, 'where o.placed_on >= year_start and o.status = any (pool)', 'where o.status = any (pool)');
  if position('>= year_start' in d) > 0 then raise exception 'season_board: a date check is left'; end if;
  execute d;

  d := pg_get_functiondef('app_private.season_days(text)'::regprocedure);
  if position('where o.placed_on >= year_start and o.status = any (done_st)' in d) = 0
     or position('where l.order_id = o.id and l.qty > 0' in d) = 0 then raise exception 'season_days has changed'; end if;
  d := replace(d, 'where o.placed_on >= year_start and o.status = any (done_st)', 'where o.status = any (done_st)');
  d := replace(d, 'where l.order_id = o.id and l.qty > 0', 'where l.order_id = o.id and l.qty > 0 and app_private.in_school_year(o.placed_on, l.term)');
  execute d;
end $do$;
