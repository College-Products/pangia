-- Pickup times: when each pickup was marked Collected, so the Forecast can show hour-by-hour pace.
-- Marked in Pangia: the exact minute. Marked in the Sheet or the Collections app: Pangia copies the Sheet every 15 minutes,
-- so the time is the midpoint between the copy before and the copy that first showed it Collected (window_min says how wide).
-- A pickup is identified by a hash of the same fields log edits match on, so no student details are stored here.

create or replace function app_private.pickup_key(p_name text, p_hall text, p_room text, p_product text)
returns text
language sql
immutable
set search_path = ''
as $$ select md5(lower(coalesce(p_name, '') || '|' || coalesce(p_hall, '') || '|' || coalesce(p_room, '') || '|' || coalesce(p_product, ''))) $$;

create table public.pickup_times (
  school_id uuid not null references public.schools (id) on delete cascade,
  pickup_key text not null,
  collected_at timestamptz not null,
  window_min integer not null default 0,
  source text not null check (source in ('pangia', 'sheet')),
  primary key (school_id, pickup_key)
);
create index pickup_times_at on public.pickup_times (collected_at);
alter table public.pickup_times enable row level security;
-- No policies: read only through the Forecast function.

-- Marked Collected in Pangia: save the exact time. Changed back: forget it.
create or replace function app_private.pickup_time_from_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind <> 'collection' or not (new.changes ? 'status') then return new; end if;
  if new.changes->'status'->>'new' = 'Collected' then
    insert into public.pickup_times (school_id, pickup_key, collected_at, window_min, source)
    values (new.school_id, app_private.pickup_key(new.match->>'studentName', new.match->>'hall', new.match->>'room', new.match->>'product'), now(), 0, 'pangia')
    on conflict (school_id, pickup_key) do update set collected_at = excluded.collected_at, window_min = 0, source = 'pangia';
  elsif new.changes->'status'->>'old' = 'Collected' then
    delete from public.pickup_times
     where school_id = new.school_id and source = 'pangia'
       and pickup_key = app_private.pickup_key(new.match->>'studentName', new.match->>'hall', new.match->>'room', new.match->>'product');
  end if;
  return new;
end
$$;
create trigger log_edits_pickup_time after insert or update of changes on public.log_edits
  for each row execute function app_private.pickup_time_from_edit();

-- The Sheet copy, now also noting pickups that turned Collected since the last copy.
create or replace function app_private.replace_log_rows(p_school uuid, p_kind text, p_file text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  prev_sync timestamptz;
  was_open text[];
begin
  if p_kind = 'cm' then
    delete from public.cm_tasks where school_id = p_school;
    with src as (
      select (r->>'row')::int row_no, r, gen_random_uuid() id from jsonb_array_elements(p_rows) r
    ), ins as (
      insert into public.cm_tasks (id, school_id, row_no, task_key, order_number, student_id, student_name, hall, room, phone, action_required,
        upgrades, services, priority, task_notes, date_added, status, completed_by, date_completed, notes)
      select id, p_school, row_no, r->>'key', r->>'order', r->>'studentId', r->>'studentName', r->>'hall', r->>'room', r->>'phone', r->>'action',
        r->>'upgrades', r->>'services', r->>'priority', r->>'taskNotes', (r->>'dateAdded')::date, r->>'status', r->>'completedBy',
        (r->>'dateCompleted')::date, r->>'notes'
      from src returning id
    )
    insert into public.cm_task_office (task_id, school_id, compensation_type, pay_per_job, hours_worked, date_paid, paid_by)
    select s.id, p_school, s.r->>'compType', s.r->>'payPerJob', s.r->>'hours', (s.r->>'datePaid')::date, s.r->>'paidBy'
    from src s
    where s.id in (select id from ins)
      and coalesce(s.r->>'compType', s.r->>'payPerJob', s.r->>'hours', s.r->>'datePaid', s.r->>'paidBy') is not null;
    select count(*) into n from public.cm_tasks where school_id = p_school;
  elsif p_kind = 'collection' then
    select ls.synced_at into prev_sync from public.log_syncs ls where ls.school_id = p_school and ls.kind = 'collection';
    select array_agg(app_private.pickup_key(c.student_name, c.hall, c.room, c.product)) into was_open
      from public.collection_tasks c where c.school_id = p_school and coalesce(c.status, 'Pending') <> 'Collected';
    delete from public.collection_tasks where school_id = p_school;
    insert into public.collection_tasks (school_id, row_no, sr_no, student_name, student_id, phone, hall, room, product, upgrades, services,
      run, status, collected_by, date_collected, notes)
    select p_school, (r->>'row')::int, r->>'srNo', r->>'studentName', r->>'studentId', r->>'phone', r->>'hall', r->>'room', r->>'product',
      r->>'upgrades', r->>'services', r->>'run', r->>'status', r->>'collectedBy', (r->>'dateCollected')::date, r->>'notes'
    from jsonb_array_elements(p_rows) r;
    get diagnostics n = row_count;
    -- Only pickups that were open at the last copy: older ones have no known time. Times already saved from Pangia are kept.
    if prev_sync is not null and was_open is not null and now() - prev_sync < interval '6 hours' then
      insert into public.pickup_times (school_id, pickup_key, collected_at, window_min, source)
      select p_school, k, prev_sync + (now() - prev_sync) / 2, ceil(extract(epoch from now() - prev_sync) / 60)::int, 'sheet'
        from (select distinct app_private.pickup_key(c.student_name, c.hall, c.room, c.product) k
                from public.collection_tasks c where c.school_id = p_school and c.status = 'Collected') x
       where k = any (was_open)
      on conflict (school_id, pickup_key) do nothing;
    end if;
  else
    raise exception 'Unknown log kind %', p_kind;
  end if;
  insert into public.log_syncs (school_id, kind, file_id, rows, synced_at) values (p_school, p_kind, p_file, n, now())
  on conflict (school_id, kind) do update set file_id = excluded.file_id, rows = excluded.rows, synced_at = excluded.synced_at;
  return n;
end
$$;
revoke all on function app_private.replace_log_rows(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function app_private.replace_log_rows(uuid, text, text, jsonb) to service_role;

-- Pickup times for the Forecast: by hour, by day, and each person's rhythm. Only times known to within 45 minutes count.
create or replace function app_private.pickup_rhythm(p_run text)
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
  runs := case when p_run = 'Fall' then array['Fall'] else array['AY', 'Spring', '4term', ''] end;
  return (
    with t as (
      select distinct on (pt.school_id, pt.pickup_key) pt.collected_at at time zone 'America/New_York' as at, pt.source,
             coalesce(nullif(trim(c.collected_by), ''), 'Not recorded') as who
        from public.pickup_times pt
        join public.collection_tasks c on c.school_id = pt.school_id
         and app_private.pickup_key(c.student_name, c.hall, c.room, c.product) = pt.pickup_key
       where pt.window_min <= 45 and coalesce(c.run, '') = any (runs) and c.status = 'Collected'
    ),
    g as (
      select who, at, at::date d, extract(epoch from at - lag(at) over (partition by who, at::date order by at)) / 60 as gap from t
    ),
    pd as (
      select who, at::date d, count(*) n, min(at) first_at, max(at) last_at from t group by 1, 2
    )
    select jsonb_build_object(
      'count', (select count(*) from t),
      'exact', (select count(*) from t where source = 'pangia'),
      'since', (select min(at)::date from t),
      'hours', coalesce((select jsonb_agg(jsonb_build_object('h', h, 'n', n) order by h)
                 from (select extract(hour from at)::int h, count(*) n from t group by 1) x), '[]'::jsonb),
      'days', coalesce((select jsonb_agg(jsonb_build_object('d', d, 'n', n, 'first', to_char(f, 'HH24:MI'), 'last', to_char(l, 'HH24:MI')) order by d)
                 from (select at::date d, count(*) n, min(at) f, max(at) l from t group by 1) x), '[]'::jsonb),
      'people', coalesce((select jsonb_agg(jsonb_build_object('name', p.who, 'n', p.n, 'days', p.days,
                   'start', p.start_min, 'end', p.end_min, 'gap', gg.gap, 'perHour', p.per_hour) order by p.n desc)
                 from (select who, sum(n) n, count(*) days,
                              round(avg(extract(hour from first_at) * 60 + extract(minute from first_at))) start_min,
                              round(avg(extract(hour from last_at) * 60 + extract(minute from last_at))) end_min,
                              round(sum(n) filter (where last_at > first_at) / nullif(sum(extract(epoch from last_at - first_at) / 3600) filter (where last_at > first_at), 0), 1) per_hour
                         from pd group by 1) p
                 left join (select who, round(avg(gap)::numeric, 1) gap from g where gap > 0 and gap <= 90 group by 1) gg on gg.who = p.who), '[]'::jsonb)
    )
  );
end
$$;
revoke all on function app_private.pickup_rhythm(text) from public, anon;
grant execute on function app_private.pickup_rhythm(text) to authenticated;

create or replace function public.pickup_rhythm(p_run text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.pickup_rhythm(p_run) $$;
revoke all on function public.pickup_rhythm(text) from public, anon;
grant execute on function public.pickup_rhythm(text) to authenticated;
