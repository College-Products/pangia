-- School portal tables: student, hall, room, item, upgrades and Rental Refund Plan (Nihaal's request, Dec 22, 2026).

-- Rental Refund Plan from an order's options. Per the store's own descriptions, the plan is sold on its own and is also
-- included in the 3-in-1, 2-in-1, Platinum and "Insurance + Refund Plan + Cleaning" bundles, and in the Total Protection Plan.
create function app_private.order_refund_plan(p_services text)
returns text
language sql
immutable
set search_path = ''
as $$ select case when coalesce(p_services, '') ~* 'refund plan|[23] ?- ?in ?- ?1 bundle|platinum service bundle|total protection plan' then 'Active' else 'Inactive' end $$;
revoke all on function app_private.order_refund_plan(text) from public, anon, authenticated;

-- What a log row says about the plan: "RRP" is Active, "no RRP" and "no refund" are Inactive, anything else says nothing.
create function app_private.log_refund_plan(p_services text)
returns text
language sql
immutable
set search_path = ''
as $$ select case when coalesce(p_services, '') ~* '\mno (rrp|refund)' then 'Inactive'
                  when coalesce(p_services, '') ~* '\mrrp\M|refund plan|[23] ?- ?in ?- ?1 bundle' then 'Active' else '' end $$;
revoke all on function app_private.log_refund_plan(text) from public, anon, authenticated;

do $do$
declare d text;
begin
  -- portal_details: who each rental is for, its upgrades and its plan.
  d := pg_get_functiondef('app_private.portal_details(uuid)'::regprocedure);
  if d not like '%''statusAt'', r.status_changed_at,%' then raise exception 'portal_details has changed'; end if;
  d := replace(d, '''statusAt'', r.status_changed_at,', $x$'statusAt', r.status_changed_at,
        'student', coalesce(w.student_name, ''), 'hall', coalesce(w.hall, ''), 'room', coalesce(w.room, ''),
        'upgrades', coalesce((select string_agg(distinct l.upgrades, ', ') from public.order_lines l where l.order_id = r.id and l.upgrades <> ''), ''),
        'plan', case when w.order_id is null then '' else app_private.order_refund_plan((select string_agg(l.services || ' ' || l.name, ', ') from public.order_lines l where l.order_id = r.id)) end,$x$);
  if d not like '%from rentals r), ''[]''%' then raise exception 'portal_details has changed'; end if;
  d := replace(d, 'from rentals r), ''[]''', 'from rentals r left join public.order_people w on w.order_id = r.id), ''[]''');
  execute d;
end $do$;

-- portal_logs: the item, upgrades and plan. What the log says comes first, then the order it belongs to:
-- by order number for tasks, and by student name for pickups (only when that name has one order at the school this season).
create or replace function app_private.portal_logs(p_school uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ok as (
    select app_private.user_role() in ('school_admin', 'manager') and app_private.can_see_school(p_school) as yes
  ), ord as (
    select o.id, o.number, lower(btrim(w.student_name)) as who, w.order_id is not null as known,
      (select string_agg(distinct l.name, ', ') from public.order_lines l where l.order_id = o.id and l.product_id is not null and l.product_id <> 'p-unit'
         and l.name !~* 'upgrade|extension|termination|transfer|fee|cleaning|assembl|disassembl|delivery|shipping|coverage|warranty|insurance') as item,
      (select string_agg(distinct l.upgrades, ', ') from public.order_lines l where l.order_id = o.id and l.upgrades <> '') as upgrades,
      app_private.order_refund_plan((select string_agg(l.services || ' ' || l.name, ', ') from public.order_lines l where l.order_id = o.id)) as plan
    from public.orders o left join public.order_people w on w.order_id = o.id, ok
    where ok.yes and o.school_id = p_school
  ), one as (
    select who, min(id) as id from ord where known and who <> '' group by who having count(*) = 1
  )
  select case when not (select yes from ok) then null else jsonb_build_object(
    'cm', coalesce((select jsonb_agg(jsonb_build_object('student', t.student_name, 'phone', t.phone, 'hall', t.hall, 'room', t.room, 'action', t.action_required,
        'item', coalesce(o.item, ''), 'upgrades', coalesce(nullif(btrim(t.upgrades), ''), o.upgrades, ''),
        'plan', coalesce(nullif(app_private.log_refund_plan(t.services), ''), case when o.known then o.plan end, ''),
        'priority', t.priority, 'added', t.date_added, 'status', t.status, 'completed', t.date_completed) order by t.row_no)
      from public.cm_tasks t left join ord o on o.number = regexp_replace(coalesce(t.order_number, ''), '\D', '', 'g')
      where t.school_id = p_school), '[]'::jsonb),
    'collection', coalesce((select jsonb_agg(jsonb_build_object('student', c.student_name, 'phone', c.phone, 'hall', c.hall, 'room', c.room, 'product', c.product,
        'upgrades', coalesce(nullif(btrim(c.upgrades), ''), o.upgrades, ''),
        'plan', coalesce(nullif(app_private.log_refund_plan(c.services), ''), o.plan, ''),
        'run', c.run, 'status', c.status, 'collected', c.date_collected) order by c.row_no)
      from public.collection_tasks c left join one n on n.who = lower(btrim(c.student_name)) left join ord o on o.id = n.id
      where c.school_id = p_school), '[]'::jsonb),
    'syncedAt', (select max(l.synced_at) from public.log_syncs l where l.school_id = p_school)
  ) end
$$;
