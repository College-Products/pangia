-- Email-link sign-in for school staff, and what Pangia needs to start up from Supabase for them.

-- 1. Who the signed-in person is: role, name, caps and schools. Only their own row.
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
    'caps', coalesce((select jsonb_agg(rc.cap order by rc.cap) from app_private.role_caps rc where rc.role = p.role), '[]'::jsonb),
    'schools', coalesce((select jsonb_agg(ps.school_id) from public.profile_schools ps where ps.profile_id = p.id), '[]'::jsonb)
  )
  from public.profiles p
  where p.user_id = (select auth.uid()) and p.status = 'active'
$$;
revoke all on function app_private.my_access() from public, anon;
grant execute on function app_private.my_access() to authenticated;

create or replace function public.my_access()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.my_access() $$;
revoke all on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated;

-- 2. Only emails on the team list (an active profile) can create a login, by email link or Google.
-- Turned on in the dashboard: Authentication, Hooks, Before User Created.
create or replace function app_private.before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles p
              where lower(p.email) = lower(event -> 'user' ->> 'email') and p.status = 'active') then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'This email is not set up in Pangia.'));
end;
$$;
revoke all on function app_private.before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema app_private to supabase_auth_admin;
grant execute on function app_private.before_user_created(jsonb) to supabase_auth_admin;

-- 3. School Admins see their own school's active contacts, as they do on the live site (contactsFor_ in Code.gs).
create policy "contacts: school admins read own school" on public.contacts for select to authenticated
  using ((select app_private.user_role()) = 'school_admin' and status = 'active' and (select app_private.can_see_school(school_id)));
