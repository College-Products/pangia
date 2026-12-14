-- Asset Library (the Assets tab). Files stay where they are (SharePoint, Google Drive, Canva):
-- this keeps the link and the details. Same rules as assetsFor_ in Code.gs:
--   Read: roles with the assets cap. A file with roles listed in "access" is only for those
--         roles (and Managers). Archived files are only shown to Managers.
--   Write: Managers only (assets.edit).

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  category text not null default 'Other' check (category in ('Spec sheet', 'SOP', 'Marketing kit', 'Poster', 'Rack card',
    'Email', 'Social', 'Logo', 'Presentation', 'Template', 'Training', 'Other')),
  audience text not null default 'Internal' check (audience in ('B2B', 'B2C', 'Internal')),
  product text check (char_length(product) <= 120),
  format text check (char_length(format) <= 12),
  source text check (char_length(source) <= 40),
  url text not null check (url ~* '^https://[^\s"''<>]+$' and char_length(url) <= 1500),
  description text check (char_length(description) <= 600),
  access public.app_role[] not null default '{}',
  tags text check (char_length(tags) <= 200),
  status text not null default 'Active' check (status in ('Active', 'Archived')),
  drive_file_id text unique,
  added_at timestamptz not null default now(),
  added_by text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.assets enable row level security;

create policy "assets: read by role" on public.assets for select to authenticated
  using (
    (select app_private.has_cap('assets'))
    and ((select app_private.is_manager())
      or (status = 'Active' and (cardinality(access) = 0 or (select app_private.user_role()) = any (access))))
  );
create policy "assets: managers insert" on public.assets for insert to authenticated
  with check ((select app_private.has_cap('assets.edit')));
create policy "assets: managers update" on public.assets for update to authenticated
  using ((select app_private.has_cap('assets.edit'))) with check ((select app_private.has_cap('assets.edit')));

revoke all on public.assets from anon;
grant select, insert, update on public.assets to authenticated;
-- Drive file ids are only for the folder sync.
revoke select on public.assets from authenticated;
grant select (id, title, category, audience, product, format, source, url, description, access, tags, status,
  added_at, added_by, updated_at, updated_by) on public.assets to authenticated;

create index on public.assets (category);
