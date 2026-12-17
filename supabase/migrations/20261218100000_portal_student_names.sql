-- School Admins see student names and phones on their school's CM tasks and pickups (Nihaal's decision, Dec 18, 2026). Still no student IDs or pay.
create or replace function app_private.portal_logs(p_school uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when not (app_private.user_role() in ('school_admin', 'manager') and app_private.can_see_school(p_school)) then null
  else jsonb_build_object(
    'cm', coalesce((select jsonb_agg(jsonb_build_object('student', t.student_name, 'phone', t.phone, 'hall', t.hall, 'room', t.room, 'action', t.action_required, 'upgrades', t.upgrades,
        'priority', t.priority, 'added', t.date_added, 'status', t.status, 'completed', t.date_completed) order by t.row_no)
      from public.cm_tasks t where t.school_id = p_school), '[]'::jsonb),
    'collection', coalesce((select jsonb_agg(jsonb_build_object('student', c.student_name, 'phone', c.phone, 'hall', c.hall, 'room', c.room, 'product', c.product, 'upgrades', c.upgrades,
        'run', c.run, 'status', c.status, 'collected', c.date_collected) order by c.row_no)
      from public.collection_tasks c where c.school_id = p_school), '[]'::jsonb),
    'syncedAt', (select max(l.synced_at) from public.log_syncs l where l.school_id = p_school)
  ) end
$$;
revoke all on function app_private.portal_logs(uuid) from public, anon;
grant execute on function app_private.portal_logs(uuid) to authenticated;
