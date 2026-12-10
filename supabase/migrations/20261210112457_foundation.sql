-- Pangia foundation: schools, programs, contacts, contracts, staff profiles and roles.
-- Mirrors the Apps Script backend (CAPS, ROLES, inScope_) so access matches today's app.
-- Every table has row-level security on. The browser only ever uses the publishable key.

-- ------------------------------------------------------------------
-- Private schema for helper functions and lookup tables.
-- It is not exposed through the Data API.
-- ------------------------------------------------------------------
create schema if not exists app_private;
revoke all on schema app_private from public, anon;
grant usage on schema app_private to authenticated;

-- ------------------------------------------------------------------
-- Types
-- ------------------------------------------------------------------
create type public.app_role as enum (
  'manager', 'customer_success', 'sales', 'finance', 'on_field', 'campus_manager', 'school_admin'
);
create type public.program_type as enum ('rental', 'lease');
create type public.contact_role as enum ('primary', 'secondary', 'housing', 'billing', 'other');
create type public.record_status as enum ('active', 'inactive');

-- ------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ------------------------------------------------------------------
create or replace function app_private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ------------------------------------------------------------------
-- Roles and capabilities (same list as CAPS in Code.gs)
-- ------------------------------------------------------------------
create table app_private.role_caps (
  role public.app_role not null,
  cap text not null,
  primary key (role, cap)
);

insert into app_private.role_caps (role, cap) values
  ('manager', '*'),
  ('customer_success', 'directory'), ('customer_success', 'contacts'), ('customer_success', 'contacts.edit'),
  ('customer_success', 'contacts.review'), ('customer_success', 'logs'), ('customer_success', 'map'),
  ('customer_success', 'contract.dates'), ('customer_success', 'listing'), ('customer_success', 'pricing'),
  ('customer_success', 'assets'), ('customer_success', 'inventory'), ('customer_success', 'onboarding'),
  ('sales', 'directory'), ('sales', 'contacts'), ('sales', 'contacts.edit'), ('sales', 'contacts.review'),
  ('sales', 'map'), ('sales', 'contract.dates'), ('sales', 'contract.docs'), ('sales', 'listing'),
  ('sales', 'pricing'), ('sales', 'assets'), ('sales', 'inventory'), ('sales', 'onboarding'),
  ('finance', 'directory'), ('finance', 'contacts'), ('finance', 'map'), ('finance', 'contract.dates'),
  ('finance', 'contract.docs'), ('finance', 'pricing'), ('finance', 'storage'), ('finance', 'storage.cost'),
  ('finance', 'assets'), ('finance', 'finance'), ('finance', 'inventory'), ('finance', 'onboarding'),
  ('on_field', 'directory'), ('on_field', 'contacts'), ('on_field', 'logs'), ('on_field', 'map'),
  ('on_field', 'pricing'), ('on_field', 'storage'), ('on_field', 'storage.cost'), ('on_field', 'storage.access'),
  ('on_field', 'storage.edit'), ('on_field', 'assets'), ('on_field', 'inventory'), ('on_field', 'inventory.edit'),
  ('on_field', 'onboarding'),
  ('campus_manager', 'contacts'), ('campus_manager', 'logs'), ('campus_manager', 'map'), ('campus_manager', 'pricing'),
  ('campus_manager', 'storage'), ('campus_manager', 'storage.access'), ('campus_manager', 'assets'),
  ('school_admin', 'pricing');

-- ------------------------------------------------------------------
-- Schools
-- ------------------------------------------------------------------
create table public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  -- Lowercase letters and digits only, like normalize_() in Code.gs. Used to match names from other systems.
  name_key text not null unique,
  -- WooCommerce University ID (for example 1639), or an old-* id for former partners.
  woo_university_id text unique,
  partner_status text,
  code text,
  products_offered text,
  service_details text,
  service_requirements text,
  school_regulations text,
  website text,
  housing_page text,
  cp_listing_page text,
  listing_notes text,
  address_line1 text,
  address_line2 text,
  city text,
  state text,
  zip text,
  hidden boolean not null default false,
  cm_log_url text,
  delivery_log_url text,
  collection_log_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger schools_touch before update on public.schools
  for each row execute function app_private.touch_updated_at();

-- Other names a school goes by on older orders (SCHOOL_ALIASES in Code.gs).
create table public.school_aliases (
  alias_key text primary key,
  school_id uuid not null references public.schools (id) on delete cascade
);
create index on public.school_aliases (school_id);

-- What the school itself keeps up to date (the Registered Info tab). School Admins can edit this.
create table public.school_registered_info (
  school_id uuid primary key references public.schools (id) on delete cascade,
  office_name text check (char_length(office_name) <= 200),
  primary_contact text check (char_length(primary_contact) <= 120),
  title text check (char_length(title) <= 120),
  email text check (char_length(email) <= 200),
  phone text check (char_length(phone) <= 40),
  mailing_address text check (char_length(mailing_address) <= 400),
  fall_move_in date,
  spring_move_out date,
  notes text check (char_length(notes) <= 1500),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create trigger school_registered_info_touch before update on public.school_registered_info
  for each row execute function app_private.touch_updated_at();

-- Rental or lease program per school, with its location (the Locations tab).
create table public.school_programs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  program public.program_type not null,
  address text,
  city text,
  state text,
  zip text,
  lat double precision,
  lng double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, program)
);
create index on public.school_programs (school_id);
create trigger school_programs_touch before update on public.school_programs
  for each row execute function app_private.touch_updated_at();

-- ------------------------------------------------------------------
-- Staff profiles and school scope (the Users & Roles sheet)
-- A profile can be added by email before the person first signs in.
-- It links to their login only after Supabase confirms that email.
-- ------------------------------------------------------------------
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null,
  email text not null,
  full_name text,
  role public.app_role not null,
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));
create trigger profiles_touch before update on public.profiles
  for each row execute function app_private.touch_updated_at();

-- Schools a person is limited to. Empty means every school for internal teams, and none for school users.
create table public.profile_schools (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  school_id uuid not null references public.schools (id) on delete cascade,
  primary key (profile_id, school_id)
);
create index on public.profile_schools (school_id);

create or replace function app_private.link_profile_on_confirm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null and new.email is not null then
    update public.profiles
       set user_id = new.id
     where user_id is null
       and lower(email) = lower(new.email);
  end if;
  return new;
end;
$$;
revoke all on function app_private.link_profile_on_confirm() from public, anon, authenticated;

create trigger on_auth_user_confirmed
  after insert or update of email_confirmed_at on auth.users
  for each row execute function app_private.link_profile_on_confirm();

-- ------------------------------------------------------------------
-- Access helpers used by the policies below
-- ------------------------------------------------------------------
create or replace function app_private.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.profiles p
   where p.user_id = (select auth.uid()) and p.status = 'active'
$$;

create or replace function app_private.user_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p
   where p.user_id = (select auth.uid()) and p.status = 'active'
$$;

create or replace function app_private.has_cap(want text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from app_private.role_caps rc
     where rc.role = app_private.user_role()
       and (rc.cap = want or rc.cap = '*')
  )
$$;

create or replace function app_private.is_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(app_private.user_role() = 'manager', false)
$$;

-- Same rule as inScope_() in Code.gs.
create or replace function app_private.can_see_school(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select app_private.current_profile_id() as pid, app_private.user_role() as role
  )
  select case
    when me.role is null then false
    when me.role = 'manager' then true
    when me.role in ('customer_success', 'sales', 'finance', 'on_field')
         and not exists (select 1 from public.profile_schools ps where ps.profile_id = me.pid) then true
    else exists (select 1 from public.profile_schools ps where ps.profile_id = me.pid and ps.school_id = target)
  end
  from me
$$;

revoke all on all functions in schema app_private from public, anon;
grant execute on function
  app_private.current_profile_id(),
  app_private.user_role(),
  app_private.has_cap(text),
  app_private.is_manager(),
  app_private.can_see_school(uuid)
to authenticated;

-- ------------------------------------------------------------------
-- Contacts (school staff). Review notes are kept apart, since only some roles see them.
-- ------------------------------------------------------------------
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  role public.contact_role not null default 'other',
  name text check (char_length(name) <= 120),
  title text check (char_length(title) <= 160),
  email text check (char_length(email) <= 200),
  phone text check (char_length(phone) <= 60),
  status public.record_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create index on public.contacts (school_id);
create trigger contacts_touch before update on public.contacts
  for each row execute function app_private.touch_updated_at();

create table public.contact_reviews (
  contact_id uuid primary key references public.contacts (id) on delete cascade,
  note text check (char_length(note) <= 300),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create trigger contact_reviews_touch before update on public.contact_reviews
  for each row execute function app_private.touch_updated_at();

-- ------------------------------------------------------------------
-- Contracts. PDFs and notes are kept apart, since only some roles see them.
-- Status (Active, Renewing soon, Expired) is worked out from the dates, not stored.
-- ------------------------------------------------------------------
create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  start_date date,
  end_date date,
  contract_type text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index on public.contracts (school_id);
create trigger contracts_touch before update on public.contracts
  for each row execute function app_private.touch_updated_at();

-- Contract PDFs and other signed documents (the Contracts PDF column and the Contract Docs tab).
create table public.contract_documents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  contract_id uuid references public.contracts (id) on delete set null,
  title text,
  kind text,
  doc_type text,
  url text check (url is null or url ~* '^https://'),
  signed date,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.contract_documents (school_id);
create index on public.contract_documents (contract_id);
create trigger contract_documents_touch before update on public.contract_documents
  for each row execute function app_private.touch_updated_at();

-- ------------------------------------------------------------------
-- Row-level security
-- ------------------------------------------------------------------
alter table public.schools enable row level security;
alter table public.school_aliases enable row level security;
alter table public.school_registered_info enable row level security;
alter table public.school_programs enable row level security;
alter table public.profiles enable row level security;
alter table public.profile_schools enable row level security;
alter table public.contacts enable row level security;
alter table public.contact_reviews enable row level security;
alter table public.contracts enable row level security;
alter table public.contract_documents enable row level security;
alter table app_private.role_caps enable row level security;

-- Schools: anyone signed in sees the schools in their scope. Hidden schools are for managers only.
create policy "schools: read in scope" on public.schools for select to authenticated
  using (app_private.can_see_school(id) and (not hidden or app_private.is_manager()));
create policy "schools: managers write" on public.schools for all to authenticated
  using (app_private.is_manager()) with check (app_private.is_manager());

create policy "school_aliases: read in scope" on public.school_aliases for select to authenticated
  using (app_private.can_see_school(school_id));
create policy "school_aliases: managers write" on public.school_aliases for all to authenticated
  using (app_private.is_manager()) with check (app_private.is_manager());

-- Registered info: read in scope. Managers and that school's School Admins can edit it.
create policy "registered_info: read in scope" on public.school_registered_info for select to authenticated
  using (app_private.can_see_school(school_id));
create policy "registered_info: managers and school admins insert" on public.school_registered_info for insert to authenticated
  with check (app_private.is_manager()
    or (app_private.user_role() = 'school_admin' and app_private.can_see_school(school_id)));
create policy "registered_info: managers and school admins update" on public.school_registered_info for update to authenticated
  using (app_private.is_manager()
    or (app_private.user_role() = 'school_admin' and app_private.can_see_school(school_id)))
  with check (app_private.is_manager()
    or (app_private.user_role() = 'school_admin' and app_private.can_see_school(school_id)));

create policy "programs: read in scope" on public.school_programs for select to authenticated
  using (app_private.can_see_school(school_id));
create policy "programs: managers write" on public.school_programs for all to authenticated
  using (app_private.is_manager()) with check (app_private.is_manager());

-- Profiles: you can read your own. Managers manage everyone. Nobody can change their own role.
create policy "profiles: read own" on public.profiles for select to authenticated
  using (user_id = (select auth.uid()) or app_private.is_manager());
create policy "profiles: managers write" on public.profiles for all to authenticated
  using (app_private.is_manager()) with check (app_private.is_manager());

create policy "profile_schools: read own" on public.profile_schools for select to authenticated
  using (profile_id = app_private.current_profile_id() or app_private.is_manager());
create policy "profile_schools: managers write" on public.profile_schools for all to authenticated
  using (app_private.is_manager()) with check (app_private.is_manager());

-- Contacts
create policy "contacts: read" on public.contacts for select to authenticated
  using (app_private.has_cap('contacts') and app_private.can_see_school(school_id));
create policy "contacts: insert" on public.contacts for insert to authenticated
  with check (app_private.has_cap('contacts.edit') and app_private.can_see_school(school_id));
create policy "contacts: update" on public.contacts for update to authenticated
  using (app_private.has_cap('contacts.edit') and app_private.can_see_school(school_id))
  with check (app_private.has_cap('contacts.edit') and app_private.can_see_school(school_id));
create policy "contacts: managers delete" on public.contacts for delete to authenticated
  using (app_private.is_manager());

create policy "contact_reviews: read and write" on public.contact_reviews for all to authenticated
  using (app_private.has_cap('contacts.review') and exists (
    select 1 from public.contacts c where c.id = contact_id and app_private.can_see_school(c.school_id)))
  with check (app_private.has_cap('contacts.review') and exists (
    select 1 from public.contacts c where c.id = contact_id and app_private.can_see_school(c.school_id)));

-- Contracts: internal teams in scope can read. Managers write.
create policy "contracts: read" on public.contracts for select to authenticated
  using (app_private.user_role() in ('manager', 'customer_success', 'sales', 'finance', 'on_field')
    and app_private.can_see_school(school_id));
create policy "contracts: managers write" on public.contracts for all to authenticated
  using (app_private.is_manager()) with check (app_private.is_manager());

create policy "contract_documents: read" on public.contract_documents for select to authenticated
  using (app_private.has_cap('contract.docs') and app_private.can_see_school(school_id));
create policy "contract_documents: managers write" on public.contract_documents for all to authenticated
  using (app_private.is_manager()) with check (app_private.is_manager());

-- ------------------------------------------------------------------
-- Table access for signed-in users. RLS above decides which rows.
-- Signed-out visitors (anon) get nothing.
-- ------------------------------------------------------------------
grant select, insert, update, delete on
  public.schools, public.school_aliases, public.school_registered_info, public.school_programs,
  public.profiles, public.profile_schools, public.contacts, public.contact_reviews,
  public.contracts, public.contract_documents
to authenticated;
revoke all on
  public.schools, public.school_aliases, public.school_registered_info, public.school_programs,
  public.profiles, public.profile_schools, public.contacts, public.contact_reviews,
  public.contracts, public.contract_documents
from anon;
