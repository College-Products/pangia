-- Season board forecast: real pace from the Collection Log and CM Log, for the team.
-- Returns raw counts; the page works out pace, predicted finish and who is behind, so a manager can change the target date live.
-- No student names, phones or rooms leave the database here: only counts, dates and the team member who did the work.

create or replace function app_private.season_forecast(p_run text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  runs text[];
begin
  if not app_private.has_cap('directory') then raise exception 'The forecast is for the College Products team.'; end if;
  -- Fall pickups are the Fall run. Year-long (AY) rentals come back in the spring, with any blank run.
  runs := case when p_run = 'Fall' then array['Fall'] else array['AY', 'Spring', '4term', ''] end;
  return jsonb_build_object(
    'run', p_run,
    'today', (now() at time zone 'America/New_York')::date,
    'schools', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'total', x.total, 'collected', x.collected, 'pending', x.pending,
        'first', x.first_day, 'last', x.last_day, 'moveOut', r.spring_move_out,
        'cms', (select string_agg(coalesce(nullif(p.full_name, ''), p.email), ', ' order by p.full_name)
                  from public.profile_schools ps join public.profiles p on p.id = ps.profile_id
                 where ps.school_id = s.id and p.status = 'active' and (p.role = 'campus_manager' or (p.role = 'school_admin' and p.also_cm)))
      ) order by x.pending desc, s.name)
      from (select c.school_id, count(*) total,
                   count(*) filter (where c.status = 'Collected') collected,
                   count(*) filter (where coalesce(c.status, 'Pending') <> 'Collected') pending,
                   min(c.date_collected) first_day, max(c.date_collected) last_day
              from public.collection_tasks c
             where coalesce(c.run, '') = any (runs)
             group by 1) x
      join public.schools s on s.id = x.school_id
      left join public.school_registered_info r on r.school_id = s.id), '[]'::jsonb),
    -- One row per school, day and person: enough for pace by school, by person and by day.
    'days', coalesce((select jsonb_agg(jsonb_build_object('s', school_id, 'd', date_collected, 'by', who, 'n', n) order by date_collected)
      from (select c.school_id, c.date_collected, coalesce(nullif(trim(c.collected_by), ''), 'Not recorded') who, count(*) n
              from public.collection_tasks c
             where coalesce(c.run, '') = any (runs) and c.status = 'Collected' and c.date_collected is not null
             group by 1, 2, 3) d), '[]'::jsonb),
    -- CM tasks: how long they take, what is still open, and who closes them.
    'cm', jsonb_build_object(
      'open', (select count(*) from public.cm_tasks where coalesce(status, 'Pending') = 'Pending'),
      'avgDays', (select round(avg(date_completed - date_added), 1) from public.cm_tasks
                   where status = 'Completed' and date_completed >= date_added and date_completed >= current_date - 90),
      'medDays', (select percentile_cont(0.5) within group (order by date_completed - date_added) from public.cm_tasks
                   where status = 'Completed' and date_completed >= date_added and date_completed >= current_date - 90),
      'doneWeek', (select count(*) from public.cm_tasks where status = 'Completed' and date_completed >= current_date - 6),
      'addedWeek', (select count(*) from public.cm_tasks where date_added >= current_date - 6),
      'schools', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'open', o.open, 'oldest', o.oldest, 'over7', o.over7) order by o.over7 desc, o.oldest)
        from (select school_id, count(*) open, min(date_added) oldest, count(*) filter (where date_added < current_date - 7) over7
                from public.cm_tasks where coalesce(status, 'Pending') = 'Pending' group by 1) o
        join public.schools s on s.id = o.school_id), '[]'::jsonb),
      'people', coalesce((select jsonb_agg(jsonb_build_object('name', who, 'done', n, 'avgDays', a, 'week', w, 'last', l) order by n desc)
        from (select coalesce(nullif(trim(completed_by), ''), 'Not recorded') who, count(*) n,
                     round(avg(date_completed - date_added) filter (where date_completed >= date_added), 1) a,
                     count(*) filter (where date_completed >= current_date - 6) w, max(date_completed) l
                from public.cm_tasks where status = 'Completed' and date_completed >= current_date - 90 group by 1 order by 2 desc limit 25) p), '[]'::jsonb)
    )
  );
end
$$;
revoke all on function app_private.season_forecast(text) from public, anon;
grant execute on function app_private.season_forecast(text) to authenticated;

create or replace function public.season_forecast(p_run text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.season_forecast(p_run) $$;
revoke all on function public.season_forecast(text) from public, anon;
grant execute on function public.season_forecast(text) to authenticated;
