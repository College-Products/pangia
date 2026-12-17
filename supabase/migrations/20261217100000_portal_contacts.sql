-- School portal: apps in the sidebar, College Products contacts, and School Admins keeping their own contacts current.

-- 1. Apps. A link shows to School Admins only when its roles list names school_admin ('*' still means staff only).
drop policy "Staff read their app links" on public.app_links;
create policy "Read app links for my role" on public.app_links
  for select to authenticated
  using (
    (select app_private.user_role()) is not null
    and (
      ((select app_private.user_role()) <> 'school_admin' and ('*' = any (roles) or (select app_private.user_role())::text = any (roles)))
      or ((select app_private.user_role()) = 'school_admin' and 'school_admin' = any (roles))
    )
  );
update public.app_links set roles = array_append(roles, 'school_admin')
  where name in ('CM Logs app', 'Collections app') and not ('school_admin' = any (roles));

-- 2. College Products contacts: team members a Manager marks on Users and Roles. Same list for every school.
alter table public.profiles
  add column portal_contact boolean not null default false,
  add column portal_title text not null default '' check (char_length(portal_title) <= 80);

create or replace function app_private.college_contacts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when app_private.user_role() is null then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('name', coalesce(nullif(p.full_name, ''), p.email), 'title', p.portal_title, 'email', p.email, 'phone', p.phone)
      order by p.full_name nulls last, p.email)
    from public.profiles p
    where p.portal_contact and p.status = 'active' and p.role <> 'school_admin'), '[]'::jsonb) end
$$;
revoke all on function app_private.college_contacts() from public, anon;
grant execute on function app_private.college_contacts() to authenticated;

create or replace function public.college_contacts()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.college_contacts() $$;
revoke all on function public.college_contacts() from public, anon;
grant execute on function public.college_contacts() to authenticated;

-- 3. School Admins add and edit contacts for their own school. The contacts_history trigger keeps every change.
drop policy "contacts: insert" on public.contacts;
create policy "contacts: insert" on public.contacts for insert to authenticated
  with check (
    (select app_private.can_see_school(school_id))
    and ((select app_private.has_cap('contacts.edit')) or (select app_private.user_role()) = 'school_admin')
  );
drop policy "contacts: update" on public.contacts;
create policy "contacts: update" on public.contacts for update to authenticated
  using (
    (select app_private.can_see_school(school_id))
    and ((select app_private.has_cap('contacts.edit')) or (select app_private.user_role()) = 'school_admin')
  )
  with check (
    (select app_private.can_see_school(school_id))
    and ((select app_private.has_cap('contacts.edit')) or (select app_private.user_role()) = 'school_admin')
  );
