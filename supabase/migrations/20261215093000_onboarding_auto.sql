-- The 12 automatic onboarding ticks, worked out from data already in Pangia (same checks as onboardingFor_ in Code.gs).
-- Runs as definer so every role with onboarding access sees the same ticks, even without access to billing or tax rows.
-- It returns only yes/no flags, never the underlying data.
create or replace function app_private.onboarding_auto(p_school uuid default null)
returns table (school_id uuid, item text, done boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select s.* from public.schools s
     where app_private.has_cap('onboarding') and app_private.can_see_school(s.id)
       and (p_school is null or s.id = p_school)
       and (p_school is not null or exists (select 1 from public.onboarding_items o where o.school_id = s.id and o.item = '_start'))
  ), cur as (
    select distinct on (c.school_id) c.* from public.contracts c
     where c.school_id in (select id from mine)
     order by c.school_id, c.end_date desc nulls last, c.start_date desc nulls last
  ), checks as (
    select m.id,
      (cur.start_date is not null and cur.end_date is not null) as contract,
      (coalesce((select d.pdf_url from public.contract_details d where d.contract_id = cur.id), '') <> ''
        or exists (select 1 from public.contract_documents d where d.contract_id = cur.id and coalesce(d.url, '') <> '')) as pdf,
      (cur.id is not null and (cur.contract_type::text not ilike '%lease%'
        or exists (select 1 from public.billing_terms b where b.school_id = m.id))) as billing,
      exists (select 1 from public.school_tax t where t.school_id = m.id and t.tax_rate is not null) as tax,
      exists (select 1 from public.school_registered_info r where r.school_id = m.id and r.fall_move_in is not null and r.spring_move_out is not null) as dates,
      exists (select 1 from public.assets a, unnest(string_to_array(coalesce(a.tags, ''), ',')) tg
               where a.status = 'Active' and a.category = 'Marketing kit'
                 and regexp_replace(replace(lower(regexp_replace(tg, '^\s*school:', '', 'i')), '&', 'and'), '[^a-z0-9]', '', 'g') = m.name_key) as kit,
      exists (select 1 from public.contacts ct where ct.school_id = m.id and ct.status::text = 'active') as contact,
      exists (select 1 from public.profile_schools ps join public.profiles p on p.id = ps.profile_id
               where ps.school_id = m.id and p.role = 'campus_manager' and p.status::text = 'active') as cm,
      exists (select 1 from public.storage_locations st where st.school_id = m.id and st.status::text = 'Active') as storage,
      (coalesce(m.cm_log_url, '') <> '' and coalesce(m.delivery_log_url, '') <> '' and coalesce(m.collection_log_url, '') <> '') as logs,
      exists (select 1 from public.woo_school_stock w where w.school_id = m.id) as dash,
      exists (select 1 from public.shipments sh where sh.type <> 'Count' and sh.to_loc ilike 'school:%'
               and regexp_replace(replace(lower(substr(sh.to_loc, 8)), '&', 'and'), '[^a-z0-9]', '', 'g') = m.name_key) as shipped
    from mine m left join cur on cur.school_id = m.id
  )
  select c.id, v.item, v.done from checks c
  cross join lateral (values ('contract', c.contract), ('pdf', c.pdf), ('billing', c.billing), ('tax', c.tax), ('dates', c.dates),
    ('kit', c.kit), ('contact', c.contact), ('cm', c.cm), ('storage', c.storage), ('logs', c.logs), ('dash', c.dash), ('shipped', c.shipped)) v(item, done)
$$;
revoke all on function app_private.onboarding_auto(uuid) from public, anon;
grant execute on function app_private.onboarding_auto(uuid) to authenticated;

create or replace function public.onboarding_auto(p_school uuid default null)
returns table (school_id uuid, item text, done boolean)
language sql
stable
security invoker
set search_path = ''
as $$ select * from app_private.onboarding_auto(p_school) $$;
revoke all on function public.onboarding_auto(uuid) from public, anon;
grant execute on function public.onboarding_auto(uuid) to authenticated;
