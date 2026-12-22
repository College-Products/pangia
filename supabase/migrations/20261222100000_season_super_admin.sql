-- The Season board is for Super Admins only.
-- School Admins keep season_board: their school portal shows their own school's progress from it.
-- season_forecast and pickup_rhythm (the first Forecast) are replaced by season_rows below. They stay for now, locked the same way,
-- so the live site keeps working until the new page is pushed.
do $do$
declare
  x record;
  src text;
begin
  for x in select * from (values
    ('season_board', $a$not (app_private.has_cap('logs') or app_private.has_cap('inventory') or app_private.user_role() = 'school_admin')$a$, $b$not (app_private.is_super_admin() or coalesce(app_private.user_role() = 'school_admin', false))$b$),
    ('season_days', $a$not (app_private.has_cap('logs') or app_private.has_cap('inventory'))$a$, 'not app_private.is_super_admin()'),
    ('season_forecast', $a$not app_private.has_cap('directory')$a$, 'not app_private.is_super_admin()'),
    ('pickup_rhythm', $a$not app_private.has_cap('directory')$a$, 'not app_private.is_super_admin()')
  ) v(fn, old_check, new_check) loop
    select pg_get_functiondef(p.oid) into src from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app_private' and p.proname = x.fn;
    if src is null or position(x.old_check in src) = 0 then raise exception 'The role check in % was not found.', x.fn; end if;
    execute replace(src, x.old_check, x.new_check);
  end loop;
end
$do$;

-- One call with every pickup and Campus Manager task, so the Forecast can filter by school, hall and room instantly.
-- No student names, IDs or phone numbers are sent.
-- Changes made in Pangia show right away, before the Sheet has been copied back.
create or replace function app_private.season_rows()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_super_admin() then raise exception 'The Season board is for Super Admins only.'; end if;
  return jsonb_build_object(
    'today', (now() at time zone 'America/New_York')::date,
    'syncedAt', (select max(synced_at) from public.log_syncs),
    'schools', coalesce((select jsonb_object_agg(s.id, jsonb_build_object('name', s.name, 'moveOut', r.spring_move_out,
        'cms', (select string_agg(coalesce(nullif(p.full_name, ''), p.email), ', ' order by p.full_name)
                  from public.profile_schools ps join public.profiles p on p.id = ps.profile_id
                 where ps.school_id = s.id and p.status = 'active' and (p.role = 'campus_manager' or (p.role = 'school_admin' and p.also_cm)))))
      from public.schools s left join public.school_registered_info r on r.school_id = s.id
      where exists (select 1 from public.collection_tasks c where c.school_id = s.id) or exists (select 1 from public.cm_tasks t where t.school_id = s.id)), '{}'::jsonb),
    'pickups', coalesce((select jsonb_agg(jsonb_build_object(
        's', c.school_id, 'h', trim(coalesce(c.hall, '')), 'r', trim(coalesce(c.room, '')), 'p', trim(coalesce(c.product, '')), 'run', trim(coalesce(c.run, '')),
        'st', coalesce(e.ch->'status'->>'new', c.status, ''),
        'by', trim(coalesce(e.ch->'by'->>'new', c.collected_by, '')),
        'd', case when e.ch ? 'date' then coalesce(e.ch->'date'->>'new', '') else coalesce(c.date_collected::text, '') end,
        't', case when pt.window_min <= 45 then to_char(pt.collected_at at time zone 'America/New_York', 'YYYY-MM-DD HH24:MI') end,
        'x', pt.source = 'pangia'))
      from public.collection_tasks c
      left join public.log_syncs ls on ls.school_id = c.school_id and ls.kind = 'collection'
      left join public.pickup_times pt on pt.school_id = c.school_id and pt.pickup_key = app_private.pickup_key(c.student_name, c.hall, c.room, c.product)
      left join lateral (select le.changes ch from public.log_edits le
          where le.school_id = c.school_id and le.kind = 'collection' and le.row_no = c.row_no
            and le.match = jsonb_build_object('studentName', coalesce(c.student_name, ''), 'hall', coalesce(c.hall, ''), 'room', coalesce(c.room, ''), 'product', coalesce(c.product, ''))
            and (le.status = 'pending' or (le.status = 'applied' and le.applied_at > ls.synced_at))
          order by le.created_at desc limit 1) e on true), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        's', t.school_id, 'h', trim(coalesce(t.hall, '')), 'r', trim(coalesce(t.room, '')), 'a', trim(coalesce(t.action_required, '')),
        'st', coalesce(e.ch->'status'->>'new', t.status, ''),
        'by', trim(coalesce(e.ch->'by'->>'new', t.completed_by, '')),
        'a0', t.date_added,
        'd', case when e.ch ? 'date' then coalesce(e.ch->'date'->>'new', '') else coalesce(t.date_completed::text, '') end))
      from public.cm_tasks t
      left join public.log_syncs ls on ls.school_id = t.school_id and ls.kind = 'cm'
      left join lateral (select le.changes ch from public.log_edits le
          where le.school_id = t.school_id and le.kind = 'cm' and le.row_no = t.row_no
            and le.match = jsonb_build_object('key', coalesce(t.task_key, ''), 'studentName', coalesce(t.student_name, ''), 'hall', coalesce(t.hall, ''), 'room', coalesce(t.room, ''), 'action', coalesce(t.action_required, ''))
            and (le.status = 'pending' or (le.status = 'applied' and le.applied_at > ls.synced_at))
          order by le.created_at desc limit 1) e on true), '[]'::jsonb)
  );
end
$$;
revoke all on function app_private.season_rows() from public, anon;
grant execute on function app_private.season_rows() to authenticated;

create or replace function public.season_rows()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.season_rows() $$;
revoke all on function public.season_rows() from public, anon;
grant execute on function public.season_rows() to authenticated;

