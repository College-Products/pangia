-- Registered info: undo a change, the same way apiUndoChange_ works in Code.gs.
-- Runs as the person calling it (security invoker), so row-level security still applies to every read and write.

-- Managers and School Admins may mark a registered-info change as undone, and only that column.
grant update (undone) on public.change_history to authenticated;
create policy "change_history: mark reg change undone" on public.change_history for update to authenticated
  using (
    kind = 'reg'
    and (select app_private.user_role()) in ('manager', 'school_admin')
    and app_private.can_see_school(school_id)
  )
  with check (undone = true);

create or replace function public.undo_registered_change(p_history_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  h public.change_history;
  col text;
  col_type text;
  cur text;
  n int;
begin
  if (select app_private.user_role()) is null
     or (select app_private.user_role()) not in ('manager', 'school_admin') then
    raise exception 'Only Managers and School Admins can undo changes.';
  end if;

  select * into h from public.change_history where id = p_history_id;
  if h.id is null then
    raise exception 'That change was not found.';
  end if;
  if h.kind <> 'reg' then
    raise exception 'That change cannot be undone.';
  end if;
  if h.undone then
    raise exception 'That change was already undone.';
  end if;

  col := case h.field_key
    when 'office' then 'office_name'
    when 'contact' then 'primary_contact'
    when 'title' then 'title'
    when 'email' then 'email'
    when 'phone' then 'phone'
    when 'address' then 'mailing_address'
    when 'moveIn' then 'fall_move_in'
    when 'moveOut' then 'spring_move_out'
    when 'notes' then 'notes'
  end;
  if col is null then
    raise exception 'That change cannot be undone.';
  end if;
  col_type := case when col in ('fall_move_in', 'spring_move_out') then 'date' else 'text' end;

  execute format('select coalesce(%I::text, '''') from public.school_registered_info where school_id = $1', col)
    into cur using h.school_id;
  if coalesce(cur, '') <> coalesce(h.new_value, '') then
    raise exception '% has changed again since then. Undo the newer change first.', h.field_label;
  end if;

  -- The history trigger records this as a new change, like the History tab did.
  execute format('update public.school_registered_info set %I = nullif($1, '''')::%s, updated_by = $2 where school_id = $3', col, col_type)
    using h.old_value, (select auth.uid()), h.school_id;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'You can only undo changes for your own school.';
  end if;

  update public.change_history set undone = true where id = h.id;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'You can only undo changes for your own school.';
  end if;
end;
$$;

revoke all on function public.undo_registered_change(uuid) from public, anon;
grant execute on function public.undo_registered_change(uuid) to authenticated;
