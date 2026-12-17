-- School Admins no longer receive their contract (dates, type, documents) in the portal data.
-- Managers previewing a school still get it. Same function otherwise.
create or replace function app_private.portal_school(p_school uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ok as (
    select 1 where app_private.user_role() in ('school_admin', 'manager') and app_private.can_see_school(p_school)
  ), s as (
    select sc.* from public.schools sc, ok where sc.id = p_school
  ), cur as (
    select c.* from public.contracts c where c.school_id = p_school
    order by c.end_date desc nulls last, c.start_date desc nulls last limit 1
  )
  select case when not exists (select 1 from s) then null else jsonb_build_object(
    'contract', case when app_private.user_role() = 'manager' then (select jsonb_build_object(
        'start', cur.start_date, 'end', cur.end_date, 'type', cur.contract_type,
        'pdf', nullif((select d.pdf_url from public.contract_details d where d.contract_id = cur.id), ''),
        'docs', coalesce((select jsonb_agg(jsonb_build_object('title', cd.title, 'url', cd.url) order by cd.created_at)
                            from public.contract_documents cd where cd.contract_id = cur.id and coalesce(cd.url, '') <> ''), '[]'::jsonb))
      from cur) end,
    'invoices', coalesce((select jsonb_agg(jsonb_build_object(
        'number', coalesce(nullif(i.qb_number, ''), i.ref), 'date', i.invoice_date, 'due', i.due_date, 'period', i.period,
        'po', i.po, 'total', i.total, 'status', i.status, 'paidAt', i.paid_at) order by i.invoice_date desc)
      from public.invoices i where i.school_id = p_school and i.status in ('In QuickBooks', 'Paid')), '[]'::jsonb),
    'kit', coalesce((select jsonb_agg(jsonb_build_object('title', a.title, 'url', a.url, 'updatedAt', a.updated_at) order by a.updated_at desc)
      from public.assets a, s
      where a.status = 'Active' and a.category = 'Marketing kit'
        and exists (select 1 from unnest(string_to_array(coalesce(a.tags, ''), ',')) tg
                     where regexp_replace(replace(lower(regexp_replace(tg, '^\s*school:', '', 'i')), '&', 'and'), '[^a-z0-9]', '', 'g') = s.name_key)), '[]'::jsonb)
  ) end
$$;
