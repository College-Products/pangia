-- A School Admin who is also their school's Campus Manager, on one email.
-- also_cm adds Campus Manager log access (the 'logs' cap) for the schools they're assigned to. Nothing else changes:
-- they keep the school portal, and their schools stay the same.

alter table public.profiles add column also_cm boolean not null default false;

-- Caps: the role's own, plus 'logs' for a School Admin marked as Campus Manager.
create or replace function app_private.has_cap(want text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from app_private.role_caps rc
     where rc.role = app_private.user_role()
       and (rc.cap = want or rc.cap = '*')
  ) or (want = 'logs' and exists (
    select 1 from public.profiles p
     where p.user_id = (select auth.uid()) and p.status = 'active' and p.role = 'school_admin' and p.also_cm
  ))
$$;

-- What Pangia starts up with. alsoCm tells the portal to show the editable logs.
create or replace function app_private.my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'email', p.email,
    'name', coalesce(p.full_name, ''),
    'role', p.role,
    'alsoCm', p.role = 'school_admin' and p.also_cm,
    'caps', coalesce((select jsonb_agg(c order by c) from (
               select rc.cap c from app_private.role_caps rc where rc.role = p.role
               union select 'logs' where p.role = 'school_admin' and p.also_cm) cc), '[]'::jsonb),
    'schools', coalesce((select jsonb_agg(ps.school_id) from public.profile_schools ps where ps.profile_id = p.id), '[]'::jsonb)
  )
  from public.profiles p
  where p.user_id = (select auth.uid()) and p.status = 'active'
$$;

-- Log sharing: School Admins marked as Campus Manager get the Sheets too.
-- Managed (people the job may remove) now includes School Admins, so unticking "Also Campus Manager" takes the Sheets away.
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
          where ps.school_id = s.id and p.status = 'active' and p.email ~ '@'
            and (p.role = 'campus_manager' or (p.role = 'school_admin' and p.also_cm))), '[]'::jsonb)
      ) order by s.name)
      from public.schools s), '[]'::jsonb),
    'managed', coalesce((
      select jsonb_agg(distinct lower(p.email)) from public.profiles p
      where p.role in ('campus_manager', 'school_admin') and p.email ~ '@'
        and lower(p.email) not like '%@collegeproducts.com'), '[]'::jsonb)
  )
$$;
