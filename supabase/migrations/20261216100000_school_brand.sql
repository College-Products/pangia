-- School logo and accent color.
-- Shown on the school's page and in its portal header. Managers set them; anyone who can see the school can see them.

alter table public.schools
  add column logo_path text check (logo_path is null or logo_path ~ '^[0-9a-f-]{36}-[0-9]{10,14}\.(png|jpg|webp|svg)$'),
  add column accent text check (accent is null or accent ~ '^#[0-9A-F]{6}$');

-- Private bucket. Files are named <school id>-<timestamp>.<ext>, so a new upload gets a fresh link.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('school-logos', 'school-logos', false, 1048576, array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The school a logo file belongs to, or null for a name that doesn't fit the pattern.
create or replace function app_private.logo_school(object_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when object_name ~ '^[0-9a-f-]{36}-[0-9]{10,14}\.(png|jpg|webp|svg)$' then left(object_name, 36)::uuid end
$$;
revoke all on function app_private.logo_school(text) from public, anon;
grant execute on function app_private.logo_school(text) to authenticated;

create policy "school logos: read in scope" on storage.objects for select to authenticated
  using (bucket_id = 'school-logos' and (select app_private.can_see_school(app_private.logo_school(name))));
create policy "school logos: managers insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'school-logos' and app_private.logo_school(name) is not null and (select app_private.is_manager()));
create policy "school logos: managers update" on storage.objects for update to authenticated
  using (bucket_id = 'school-logos' and (select app_private.is_manager()))
  with check (bucket_id = 'school-logos' and app_private.logo_school(name) is not null and (select app_private.is_manager()));
create policy "school logos: managers delete" on storage.objects for delete to authenticated
  using (bucket_id = 'school-logos' and (select app_private.is_manager()));
