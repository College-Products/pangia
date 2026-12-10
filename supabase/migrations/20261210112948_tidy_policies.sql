-- Fix-ups from the Supabase security and performance checker.

-- 1. rls_auto_enable() comes from the "Enable RLS automatically" project setting.
--    It runs on its own as an event trigger, so nobody needs to call it through the API.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;

-- 2. Replace each "managers write" policy (which also covered reading) with separate
--    insert, update and delete policies, so every table has one read rule.
--    The read rules already let managers see everything.
--    (select ...) lets Postgres check the manager test once per query, not once per row.

drop policy "schools: managers write" on public.schools;
create policy "schools: managers insert" on public.schools for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "schools: managers update" on public.schools for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "schools: managers delete" on public.schools for delete to authenticated
  using ((select app_private.is_manager()));

drop policy "school_aliases: managers write" on public.school_aliases;
create policy "school_aliases: managers insert" on public.school_aliases for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "school_aliases: managers update" on public.school_aliases for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "school_aliases: managers delete" on public.school_aliases for delete to authenticated
  using ((select app_private.is_manager()));

drop policy "programs: managers write" on public.school_programs;
create policy "programs: managers insert" on public.school_programs for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "programs: managers update" on public.school_programs for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "programs: managers delete" on public.school_programs for delete to authenticated
  using ((select app_private.is_manager()));

drop policy "profiles: managers write" on public.profiles;
create policy "profiles: managers insert" on public.profiles for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "profiles: managers update" on public.profiles for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "profiles: managers delete" on public.profiles for delete to authenticated
  using ((select app_private.is_manager()));

drop policy "profile_schools: managers write" on public.profile_schools;
create policy "profile_schools: managers insert" on public.profile_schools for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "profile_schools: managers update" on public.profile_schools for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "profile_schools: managers delete" on public.profile_schools for delete to authenticated
  using ((select app_private.is_manager()));

drop policy "contracts: managers write" on public.contracts;
create policy "contracts: managers insert" on public.contracts for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "contracts: managers update" on public.contracts for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "contracts: managers delete" on public.contracts for delete to authenticated
  using ((select app_private.is_manager()));

drop policy "contract_documents: managers write" on public.contract_documents;
create policy "contract_documents: managers insert" on public.contract_documents for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "contract_documents: managers update" on public.contract_documents for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "contract_documents: managers delete" on public.contract_documents for delete to authenticated
  using ((select app_private.is_manager()));

-- 3. Same once-per-query check for the read rules that test the manager role.
drop policy "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles for select to authenticated
  using (user_id = (select auth.uid()) or (select app_private.is_manager()));

drop policy "profile_schools: read own" on public.profile_schools;
create policy "profile_schools: read own" on public.profile_schools for select to authenticated
  using (profile_id = (select app_private.current_profile_id()) or (select app_private.is_manager()));
