-- Logs in Pangia, phase 1: a copy of every CM Log and Collection Log row.
-- The Google Sheets are still where edits happen. Apps Script sends a log's rows whenever its Sheet changes
-- (the sync-log-rows function), and each send replaces that school's rows.
-- Student names, IDs and phones are here for staff and Campus Managers. School Admins only get them
-- without those fields, through portal_logs(). Pay and hours (Office Use) are for Managers and Finance only.

create table public.cm_tasks (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  row_no integer not null,
  task_key text,
  order_number text,
  student_id text,
  student_name text,
  hall text,
  room text,
  phone text,
  action_required text,
  upgrades text,
  services text,
  priority text,
  task_notes text,
  date_added date,
  status text,
  completed_by text,
  date_completed date,
  notes text,
  synced_at timestamptz not null default now()
);
create index cm_tasks_school on public.cm_tasks (school_id, row_no);

create table public.cm_task_office (
  task_id uuid primary key references public.cm_tasks (id) on delete cascade,
  school_id uuid not null references public.schools (id) on delete cascade,
  compensation_type text,
  pay_per_job text,
  hours_worked text,
  date_paid date,
  paid_by text
);
create index cm_task_office_school on public.cm_task_office (school_id);

create table public.collection_tasks (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  row_no integer not null,
  sr_no text,
  student_name text,
  student_id text,
  phone text,
  hall text,
  room text,
  product text,
  upgrades text,
  services text,
  run text,
  status text,
  collected_by text,
  date_collected date,
  notes text,
  synced_at timestamptz not null default now()
);
create index collection_tasks_school on public.collection_tasks (school_id, row_no);

-- When each school's logs were last copied, and from which file.
create table public.log_syncs (
  school_id uuid not null references public.schools (id) on delete cascade,
  kind text not null check (kind in ('cm', 'collection')),
  file_id text not null,
  rows integer not null,
  synced_at timestamptz not null default now(),
  primary key (school_id, kind)
);

alter table public.cm_tasks enable row level security;
alter table public.cm_task_office enable row level security;
alter table public.collection_tasks enable row level security;
alter table public.log_syncs enable row level security;

create policy "cm_tasks: read with logs" on public.cm_tasks for select to authenticated
  using ((select app_private.has_cap('logs')) and (select app_private.can_see_school(school_id)));
create policy "collection_tasks: read with logs" on public.collection_tasks for select to authenticated
  using ((select app_private.has_cap('logs')) and (select app_private.can_see_school(school_id)));
create policy "cm_task_office: managers and finance" on public.cm_task_office for select to authenticated
  using (((select app_private.is_manager()) or (select app_private.has_cap('finance'))) and (select app_private.can_see_school(school_id)));
create policy "log_syncs: read with logs" on public.log_syncs for select to authenticated
  using ((select app_private.has_cap('logs')) and (select app_private.can_see_school(school_id)));
grant select on public.cm_tasks, public.cm_task_office, public.collection_tasks, public.log_syncs to authenticated;

-- Replaces one school's rows of one log in a single step. Only the sync-log-rows function (service_role) calls it.
create or replace function app_private.replace_log_rows(p_school uuid, p_kind text, p_file text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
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
    delete from public.collection_tasks where school_id = p_school;
    insert into public.collection_tasks (school_id, row_no, sr_no, student_name, student_id, phone, hall, room, product, upgrades, services,
      run, status, collected_by, date_collected, notes)
    select p_school, (r->>'row')::int, r->>'srNo', r->>'studentName', r->>'studentId', r->>'phone', r->>'hall', r->>'room', r->>'product',
      r->>'upgrades', r->>'services', r->>'run', r->>'status', r->>'collectedBy', (r->>'dateCollected')::date, r->>'notes'
    from jsonb_array_elements(p_rows) r;
    get diagnostics n = row_count;
  else
    raise exception 'Unknown log kind %', p_kind;
  end if;
  insert into public.log_syncs (school_id, kind, file_id, rows, synced_at) values (p_school, p_kind, p_file, n, now())
  on conflict (school_id, kind) do update set file_id = excluded.file_id, rows = excluded.rows, synced_at = excluded.synced_at;
  return n;
end
$$;
revoke all on function app_private.replace_log_rows(uuid, text, text, jsonb) from public, anon, authenticated;
grant usage on schema app_private to service_role;
grant execute on function app_private.replace_log_rows(uuid, text, text, jsonb) to service_role;

-- The function the sync-log-rows Edge Function calls (only service_role may run it).
create or replace function public.replace_log_rows(p_school uuid, p_kind text, p_file text, p_rows jsonb)
returns integer
language sql
security invoker
set search_path = ''
as $$ select app_private.replace_log_rows(p_school, p_kind, p_file, p_rows) $$;
revoke all on function public.replace_log_rows(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.replace_log_rows(uuid, text, text, jsonb) to service_role;

-- School Admins: their school's CM tasks and pickups, without student names, IDs or phones, and without pay.
create or replace function app_private.portal_logs(p_school uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (app_private.user_role() in ('school_admin', 'manager') and app_private.can_see_school(p_school)) then null
  else jsonb_build_object(
    'cm', coalesce((select jsonb_agg(jsonb_build_object('hall', t.hall, 'room', t.room, 'action', t.action_required, 'upgrades', t.upgrades,
        'priority', t.priority, 'added', t.date_added, 'status', t.status, 'completed', t.date_completed) order by t.row_no)
      from public.cm_tasks t where t.school_id = p_school), '[]'::jsonb),
    'collection', coalesce((select jsonb_agg(jsonb_build_object('hall', c.hall, 'room', c.room, 'product', c.product, 'upgrades', c.upgrades,
        'run', c.run, 'status', c.status, 'collected', c.date_collected) order by c.row_no)
      from public.collection_tasks c where c.school_id = p_school), '[]'::jsonb),
    'syncedAt', (select max(l.synced_at) from public.log_syncs l where l.school_id = p_school)
  ) end
$$;
revoke all on function app_private.portal_logs(uuid) from public, anon;
grant execute on function app_private.portal_logs(uuid) to authenticated;

create or replace function public.portal_logs(p_school uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.portal_logs(p_school) $$;
revoke all on function public.portal_logs(uuid) from public, anon;
grant execute on function public.portal_logs(uuid) to authenticated;
