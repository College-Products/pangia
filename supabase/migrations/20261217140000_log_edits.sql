-- Logs in Pangia, phase 2: edits made in Pangia are saved back to the Google Sheet.
-- The Sheet stays the master copy. Pangia queues each change here, Apps Script (applyLogEdits)
-- writes it into the right row, and the next copy refreshes cm_tasks and collection_tasks.
-- If the Sheet cell changed in the meantime, the Sheet's value is kept and the edit is marked 'conflict'.

create table public.log_edits (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  kind text not null check (kind in ('cm', 'collection')),
  row_no integer not null,
  -- What the row looked like, so Apps Script can find it again if rows moved:
  -- {key, studentName, hall, room, action} for the CM Log, {studentName, hall, room, product} for the Collection Log.
  match jsonb not null,
  -- {field: {old, new}} for status, by, date and notes. Dates are YYYY-MM-DD.
  changes jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'applied', 'conflict', 'failed')),
  message text not null default '' check (char_length(message) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  applied_at timestamptz
);
create index log_edits_pending on public.log_edits (created_at) where status = 'pending';
create index log_edits_school on public.log_edits (school_id, kind, row_no);

alter table public.log_edits enable row level security;
create policy "log_edits: read with logs" on public.log_edits for select to authenticated
  using ((select app_private.has_cap('logs')) and (select app_private.can_see_school(school_id)));
grant select on public.log_edits to authenticated;

-- Queues one row's change. Staff with the logs cap and Campus Managers, for schools they can see.
-- p_values: {status, by, date, notes}. Leaving a key out keeps that field as it is.
-- Marking a task Completed (or a pickup Collected) fills an empty date with today and an empty "by" with your name,
-- the same as the CM Logs app does.
create or replace function app_private.queue_log_edit(p_kind text, p_id uuid, p_values jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  me uuid := app_private.current_profile_id();
  my_name text;
  done_word text := case p_kind when 'cm' then 'Completed' else 'Collected' end;
  allowed text[] := case p_kind when 'cm' then array['Pending', 'Partially Completed', 'Completed', 'Cancelled', 'No Action Needed']
                                else array['Pending', 'Collected'] end;
  cur jsonb;
  nxt jsonb;
  ch jsonb := '{}'::jsonb;
  f text;
  prev public.log_edits;
  merged jsonb;
  out_row public.log_edits;
begin
  if p_kind not in ('cm', 'collection') then raise exception 'Unknown log.' using errcode = '22023'; end if;
  if me is null or not app_private.has_cap('logs') then raise exception 'Your role cannot edit the logs.' using errcode = '42501'; end if;

  if p_kind = 'cm' then
    select t.school_id, t.row_no, t.status, t.completed_by by_name, t.date_completed d, t.notes,
           jsonb_build_object('key', coalesce(t.task_key, ''), 'studentName', coalesce(t.student_name, ''), 'hall', coalesce(t.hall, ''),
             'room', coalesce(t.room, ''), 'action', coalesce(t.action_required, '')) m
      into r from public.cm_tasks t where t.id = p_id;
  else
    select c.school_id, c.row_no, c.status, c.collected_by by_name, c.date_collected d, c.notes,
           jsonb_build_object('studentName', coalesce(c.student_name, ''), 'hall', coalesce(c.hall, ''),
             'room', coalesce(c.room, ''), 'product', coalesce(c.product, '')) m
      into r from public.collection_tasks c where c.id = p_id;
  end if;
  if not found then raise exception 'This log was just refreshed from the Sheet. Reload the page and try again.' using errcode = 'P0002'; end if;
  if not app_private.can_see_school(r.school_id) then raise exception 'That school is not assigned to you.' using errcode = '42501'; end if;

  cur := jsonb_build_object('status', coalesce(r.status, ''), 'by', coalesce(r.by_name, ''),
    'date', coalesce(to_char(r.d, 'YYYY-MM-DD'), ''), 'notes', coalesce(r.notes, ''));

  -- One pending edit per row: a second change before Apps Script runs builds on the first and is merged into it.
  select * into prev from public.log_edits e
   where e.school_id = r.school_id and e.kind = p_kind and e.row_no = r.row_no and e.match = r.m and e.status = 'pending'
   order by e.created_at desc limit 1 for update;
  nxt := cur;
  if prev.id is not null then
    select nxt || coalesce(jsonb_object_agg(k, v->>'new'), '{}'::jsonb) into nxt from jsonb_each(prev.changes) x(k, v);
  end if;

  if p_values ? 'status' then nxt := nxt || jsonb_build_object('status', btrim(coalesce(p_values->>'status', ''))); end if;
  if p_values ? 'by' then nxt := nxt || jsonb_build_object('by', left(btrim(coalesce(p_values->>'by', '')), 120)); end if;
  if p_values ? 'notes' then nxt := nxt || jsonb_build_object('notes', left(btrim(coalesce(p_values->>'notes', '')), 2000)); end if;
  if p_values ? 'date' then
    if coalesce(p_values->>'date', '') <> '' and (p_values->>'date') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'The date must be a date.' using errcode = '22023';
    end if;
    nxt := nxt || jsonb_build_object('date', coalesce(p_values->>'date', ''));
  end if;
  if not ((nxt->>'status') = any (allowed) or (nxt->>'status') = (cur->>'status')) then raise exception 'Pick a status from the list.' using errcode = '22023'; end if;

  if (nxt->>'status') = done_word and (cur->>'status') <> done_word then
    if (nxt->>'date') = '' then nxt := nxt || jsonb_build_object('date', to_char(current_date, 'YYYY-MM-DD')); end if;
    if (nxt->>'by') = '' then
      select coalesce(nullif(btrim(p.full_name), ''), p.email) into my_name from public.profiles p where p.id = me;
      nxt := nxt || jsonb_build_object('by', left(coalesce(my_name, ''), 120));
    end if;
  end if;

  foreach f in array array['status', 'by', 'date', 'notes'] loop
    if prev.id is not null and prev.changes ? f then
      ch := ch || jsonb_build_object(f, jsonb_build_object('old', prev.changes->f->>'old', 'new', nxt->>f));
    elsif (nxt->>f) is distinct from (cur->>f) then
      ch := ch || jsonb_build_object(f, jsonb_build_object('old', cur->>f, 'new', nxt->>f));
    end if;
  end loop;
  -- Drop fields that end up back where they started.
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into merged from jsonb_each(ch) x(k, v) where v->>'old' is distinct from v->>'new';

  if prev.id is not null then
    if merged = '{}'::jsonb then
      delete from public.log_edits where id = prev.id;
      return null;
    end if;
    update public.log_edits set changes = merged, updated_at = now() where id = prev.id returning * into out_row;
  else
    if merged = '{}'::jsonb then return null; end if;
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into my_name from public.profiles p where p.id = me;
    insert into public.log_edits (school_id, kind, row_no, match, changes, created_by, created_by_name)
    values (r.school_id, p_kind, r.row_no, r.m, merged, me, left(coalesce(my_name, ''), 120))
    returning * into out_row;
  end if;
  return to_jsonb(out_row);
end;
$$;
revoke all on function app_private.queue_log_edit(text, uuid, jsonb) from public, anon;
grant execute on function app_private.queue_log_edit(text, uuid, jsonb) to authenticated;

create or replace function public.queue_log_edit(p_kind text, p_id uuid, p_values jsonb)
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app_private.queue_log_edit(p_kind, p_id, p_values) $$;
revoke all on function public.queue_log_edit(text, uuid, jsonb) from public, anon;
grant execute on function public.queue_log_edit(text, uuid, jsonb) to authenticated;

-- For the log-edits function (service_role only): pending edits with the Sheet each one goes to.
create or replace function app_private.pending_log_edits()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'school', s.name, 'fileId', l.file_id,
    'row', e.row_no, 'match', e.match, 'changes', e.changes) order by e.created_at), '[]'::jsonb)
  from (select * from public.log_edits where status = 'pending' order by created_at limit 300) e
  join public.schools s on s.id = e.school_id
  left join public.log_syncs l on l.school_id = e.school_id and l.kind = e.kind
$$;

-- p_results: [{id, status: applied | conflict | failed, message}]
create or replace function app_private.finish_log_edits(p_results jsonb)
returns integer
language sql
security definer
set search_path = ''
as $$
  with r as (
    select (x->>'id')::uuid id, x->>'status' st, left(coalesce(x->>'message', ''), 500) msg
    from jsonb_array_elements(p_results) x
    where x->>'status' in ('applied', 'conflict', 'failed')
  ), u as (
    update public.log_edits e set status = r.st, message = r.msg, updated_at = now(),
      applied_at = case when r.st = 'applied' then now() else e.applied_at end
    from r where e.id = r.id and e.status = 'pending'
    returning 1
  )
  select count(*)::int from u
$$;

revoke all on function app_private.pending_log_edits() from public, anon, authenticated;
revoke all on function app_private.finish_log_edits(jsonb) from public, anon, authenticated;
grant execute on function app_private.pending_log_edits() to service_role;
grant execute on function app_private.finish_log_edits(jsonb) to service_role;

create or replace function public.pending_log_edits()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select app_private.pending_log_edits() $$;
create or replace function public.finish_log_edits(p_results jsonb)
returns integer language sql security invoker set search_path = ''
as $$ select app_private.finish_log_edits(p_results) $$;
revoke all on function public.pending_log_edits() from public, anon, authenticated;
revoke all on function public.finish_log_edits(jsonb) from public, anon, authenticated;
grant execute on function public.pending_log_edits() to service_role;
grant execute on function public.finish_log_edits(jsonb) to service_role;
