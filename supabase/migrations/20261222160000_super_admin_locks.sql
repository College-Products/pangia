-- Super Admins only: adding people and changing roles, the Year-end summary, and Campus Manager pay.
-- Other Managers can still see the people list, but not change it.

-- 1. People and the schools they cover
drop policy "profiles: managers insert" on public.profiles;
drop policy "profiles: managers update" on public.profiles;
drop policy "profiles: managers delete" on public.profiles;
create policy "profiles: super admins insert" on public.profiles for insert to authenticated
  with check ((select app_private.is_super_admin()));
create policy "profiles: super admins update" on public.profiles for update to authenticated
  using ((select app_private.is_super_admin())) with check ((select app_private.is_super_admin()));
create policy "profiles: super admins delete" on public.profiles for delete to authenticated
  using ((select app_private.is_super_admin()));

drop policy "profile_schools: managers insert" on public.profile_schools;
drop policy "profile_schools: managers update" on public.profile_schools;
drop policy "profile_schools: managers delete" on public.profile_schools;
create policy "profile_schools: super admins insert" on public.profile_schools for insert to authenticated
  with check ((select app_private.is_super_admin()));
create policy "profile_schools: super admins update" on public.profile_schools for update to authenticated
  using ((select app_private.is_super_admin())) with check ((select app_private.is_super_admin()));
create policy "profile_schools: super admins delete" on public.profile_schools for delete to authenticated
  using ((select app_private.is_super_admin()));

-- 2. Campus Manager pay (the Office Use columns of the CM Log)
drop policy "cm_task_office: managers and finance" on public.cm_task_office;
create policy "cm_task_office: super admins" on public.cm_task_office for select to authenticated
  using ((select app_private.is_super_admin()));

-- 3. Year-end summary: the same query as before, behind a Super Admin check
alter function public.finance_year_lines(int) set schema app_private;
create function public.finance_year_lines(p_year int)
returns table (dim text, key text, school_id uuid, qty numeric, net numeric, tax numeric)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not app_private.is_super_admin() then raise exception 'The Year-end summary is for Super Admins only.'; end if;
  return query select * from app_private.finance_year_lines(p_year);
end
$$;
revoke all on function public.finance_year_lines(int) from public, anon;
grant execute on function public.finance_year_lines(int) to authenticated;
