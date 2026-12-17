-- College Products contacts on every school portal: one shared list, the same for every school.
-- Replaces the per-profile "Show on school portals" flag, because the list also holds the office line,
-- the customer service email and people who aren't Pangia users.

create table public.college_contact_points (
  id uuid primary key default gen_random_uuid(),
  sort integer not null default 0,
  name text not null check (char_length(name) between 1 and 120),
  title text not null default '' check (char_length(title) <= 80),
  email text not null default '' check (email = '' or (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' and char_length(email) <= 200)),
  phone text not null default '' check (char_length(phone) <= 40),
  updated_at timestamptz not null default now()
);
alter table public.college_contact_points enable row level security;
-- Everyone with a role reads it through college_contacts(). Managers read and change it directly.
create policy "college_contact_points: managers" on public.college_contact_points for all to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
grant select, insert, update, delete on public.college_contact_points to authenticated;

insert into public.college_contact_points (sort, name, title, email, phone) values
  (1, 'Dillon Hennings', 'Operations', 'dillon@collegeproducts.com', ''),
  (2, 'Kaitlyn Hennings', 'Finance', 'kaitlyn@collegeproducts.com', ''),
  (3, 'Stephanie Bush', 'Account Manager', 'stephanie.bush@collegeproducts.com', ''),
  (4, 'Nihaal Karkera', 'Marketing', 'nihaal.karkera@collegeproducts.com', ''),
  (5, 'Office line', '', '', '712.226.3250'),
  (6, 'Customer service', '', 'cs@collegeproducts.com', '');

create or replace function app_private.college_contacts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when app_private.user_role() is null then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('name', c.name, 'title', c.title, 'email', c.email, 'phone', c.phone) order by c.sort, c.name)
    from public.college_contact_points c), '[]'::jsonb) end
$$;
