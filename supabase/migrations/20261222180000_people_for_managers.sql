-- Users and Roles is for every Manager again. Year-end, CM pay and the Season board stay with Super Admins.
drop policy "profiles: super admins insert" on public.profiles;
drop policy "profiles: super admins update" on public.profiles;
drop policy "profiles: super admins delete" on public.profiles;
create policy "profiles: managers insert" on public.profiles for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "profiles: managers update" on public.profiles for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "profiles: managers delete" on public.profiles for delete to authenticated
  using ((select app_private.is_manager()));

drop policy "profile_schools: super admins insert" on public.profile_schools;
drop policy "profile_schools: super admins update" on public.profile_schools;
drop policy "profile_schools: super admins delete" on public.profile_schools;
create policy "profile_schools: managers insert" on public.profile_schools for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "profile_schools: managers update" on public.profile_schools for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "profile_schools: managers delete" on public.profile_schools for delete to authenticated
  using ((select app_private.is_manager()));

-- Only a Super Admin can make a Super Admin (also when adding someone new), or change a Super Admin's
-- role, status or sign-in. Changes made by the database itself (no signed-in user) are allowed.
create or replace function app_private.guard_super_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not app_private.is_super_admin() then
    if tg_op = 'INSERT' then
      if new.super_admin then raise exception 'Only a Super Admin can change Super Admin access.'; end if;
    elsif tg_op = 'DELETE' then
      if old.super_admin then raise exception 'Only a Super Admin can remove a Super Admin.'; end if;
    elsif new.super_admin is distinct from old.super_admin then
      raise exception 'Only a Super Admin can change Super Admin access.';
    elsif old.super_admin and (new.role, new.status, new.email, new.user_id) is distinct from (old.role, old.status, old.email, old.user_id) then
      raise exception 'Only a Super Admin can change a Super Admin''s role or status.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;
drop trigger profiles_guard_super_admin on public.profiles;
create trigger profiles_guard_super_admin before insert or update or delete on public.profiles
  for each row execute function app_private.guard_super_admin();
