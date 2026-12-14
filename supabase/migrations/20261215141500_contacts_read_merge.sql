-- One read rule for contacts instead of two (same access, checked once per query).
drop policy "contacts: read" on public.contacts;
drop policy "contacts: school admins read own school" on public.contacts;
create policy "contacts: read" on public.contacts for select to authenticated
  using (
    (select app_private.can_see_school(school_id))
    and ((select app_private.has_cap('contacts'))
         or ((select app_private.user_role()) = 'school_admin' and status = 'active'))
  );
