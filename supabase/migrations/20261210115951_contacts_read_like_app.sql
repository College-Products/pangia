-- Contacts: match who can read them in today's app (contactsFor_ in Code.gs).
-- Everyone sees the active contacts for schools in their scope. That includes School Admins,
-- who see "Contacts on file" for their own school.
-- Only roles that can edit contacts also see inactive ones.
drop policy "contacts: read" on public.contacts;
create policy "contacts: read" on public.contacts for select to authenticated
  using (
    app_private.can_see_school(school_id)
    and (status = 'active' or (select app_private.has_cap('contacts.edit')))
  );
