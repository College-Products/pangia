-- Who should be able to edit each school's CM, Collection and Delivery Log in Google Sheets.
-- Apps Script (syncLogAccess in Code.gs) reads this through the log-edits function and updates sharing on the files.
-- Editors: the school's active Campus Managers in Pangia.
-- Managed: every Campus Manager email Pangia knows (active or not). Apps Script only ever removes people on this list,
-- so anyone shared by hand (our team, the file owner, others) is never touched.
create or replace function app_private.log_access_list()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'schools', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', s.name,
        'keys', (select jsonb_agg(distinct k) from (
                   select s.name_key k
                   union select a.alias_key from public.school_aliases a where a.school_id = s.id) kk where k is not null),
        'emails', coalesce((
          select jsonb_agg(distinct lower(p.email))
          from public.profile_schools ps join public.profiles p on p.id = ps.profile_id
          where ps.school_id = s.id and p.role = 'campus_manager' and p.status = 'active' and p.email ~ '@'), '[]'::jsonb)
      ) order by s.name)
      from public.schools s), '[]'::jsonb),
    'managed', coalesce((
      select jsonb_agg(distinct lower(p.email)) from public.profiles p
      where p.role = 'campus_manager' and p.email ~ '@'
        and lower(p.email) not like '%@collegeproducts.com'), '[]'::jsonb)
  )
$$;
revoke all on function app_private.log_access_list() from public, anon, authenticated;
grant execute on function app_private.log_access_list() to service_role;

create or replace function public.log_access_list()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select app_private.log_access_list() $$;
revoke all on function public.log_access_list() from public, anon, authenticated;
grant execute on function public.log_access_list() to service_role;
