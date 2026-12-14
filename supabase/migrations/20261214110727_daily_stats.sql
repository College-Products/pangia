-- Home sparklines (the Daily Stats tab). One row per day, saved when a Manager opens Home.
-- Web orders and revenue per day are worked out live from the synced orders instead.

create table public.daily_stats (
  day date primary key,
  schools integer,
  avg_health integer,
  critical integer,
  in_stock numeric,
  ordered numeric,
  renewals integer,
  updated_at timestamptz not null default now()
);
alter table public.daily_stats enable row level security;

-- Staff roles read (everyone with the directory). School Admins and Campus Managers don't.
create policy "daily stats: staff read" on public.daily_stats for select to authenticated
  using ((select app_private.has_cap('directory')));
create policy "daily stats: managers insert" on public.daily_stats for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "daily stats: managers update" on public.daily_stats for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));

revoke all on public.daily_stats from anon;
grant select, insert, update on public.daily_stats to authenticated;

-- Web orders and revenue per day (recordWebDaily_ in Code.gs): items, other fees and processing fees.
create or replace function app_private.web_daily(p_days int)
returns table (day date, orders bigint, revenue numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_cap('directory') then
    raise exception 'Your role cannot see these numbers.';
  end if;
  return query
  select d::date, count(o.id), coalesce(round(sum(o.items_net + o.other_fees + o.processing_fee), 2), 0)
  from generate_series(current_date - least(greatest(p_days, 1), 90), current_date, interval '1 day') d
  left join public.orders o on o.placed_on = d::date
  group by d
  order by d;
end;
$$;
revoke all on function app_private.web_daily(int) from public, anon;
grant execute on function app_private.web_daily(int) to authenticated;

create or replace function public.web_daily(p_days int)
returns table (day date, orders bigint, revenue numeric)
language sql stable security invoker set search_path = ''
as $$ select * from app_private.web_daily(p_days); $$;
revoke all on function public.web_daily(int) from public, anon;
grant execute on function public.web_daily(int) to authenticated;
