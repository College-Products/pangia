-- Storage locations (the Storage tab). Split in three, so each role reads only what it may:
--   storage_locations  everyone with the storage cap (closed ones only for storage.edit)
--   storage_costs      monthly rate, storage.cost
--   storage_access     gate code, padlock, account email and login, storage.access
-- Every change is recorded in change_history (kind 'storage'). Codes are recorded as changed, never written there.

create table public.storage_locations (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  type text not null default 'Other'
    check (type in ('Self storage', 'On campus', 'Semi parking', 'Yard', 'Warehouse', 'Other')),
  company text check (char_length(company) <= 160),
  address text check (char_length(address) <= 300),
  city text check (char_length(city) <= 80),
  state text check (char_length(state) <= 40),
  zip text check (char_length(zip) <= 12),
  size text check (char_length(size) <= 80),
  unit text check (char_length(unit) <= 80),
  contact text check (char_length(contact) <= 160),
  website text check (website is null or website ~* '^https://'),
  notes text check (char_length(notes) <= 1000),
  status text not null default 'Active' check (status in ('Active', 'Closed')),
  lat double precision,
  lng double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  check (coalesce(company, '') <> '' or coalesce(address, '') <> '')
);
create index on public.storage_locations (school_id);
create trigger storage_locations_touch before update on public.storage_locations
  for each row execute function app_private.touch_updated_at();

create table public.storage_costs (
  storage_id uuid primary key references public.storage_locations (id) on delete cascade,
  monthly_rate text check (char_length(monthly_rate) <= 20),
  updated_at timestamptz not null default now()
);
create trigger storage_costs_touch before update on public.storage_costs
  for each row execute function app_private.touch_updated_at();

create table public.storage_access (
  storage_id uuid primary key references public.storage_locations (id) on delete cascade,
  gate_code text check (char_length(gate_code) <= 60),
  padlock text check (char_length(padlock) <= 60),
  account_email text check (char_length(account_email) <= 200),
  account_login text check (char_length(account_login) <= 200),
  updated_at timestamptz not null default now()
);
create trigger storage_access_touch before update on public.storage_access
  for each row execute function app_private.touch_updated_at();

-- ------------------------------------------------------------------
-- Row-level security
-- ------------------------------------------------------------------
alter table public.storage_locations enable row level security;
alter table public.storage_costs enable row level security;
alter table public.storage_access enable row level security;

create policy "storage: read in scope" on public.storage_locations for select to authenticated
  using (
    (select app_private.has_cap('storage'))
    and app_private.can_see_school(school_id)
    and (status = 'Active' or (select app_private.has_cap('storage.edit')))
  );
create policy "storage: editors insert" on public.storage_locations for insert to authenticated
  with check ((select app_private.has_cap('storage.edit')) and app_private.can_see_school(school_id));
create policy "storage: editors update" on public.storage_locations for update to authenticated
  using ((select app_private.has_cap('storage.edit')) and app_private.can_see_school(school_id))
  with check ((select app_private.has_cap('storage.edit')) and app_private.can_see_school(school_id));

-- The parent row must be visible to this person, so scope follows storage_locations.
create policy "storage_costs: read" on public.storage_costs for select to authenticated
  using ((select app_private.has_cap('storage.cost'))
    and exists (select 1 from public.storage_locations l where l.id = storage_id));
create policy "storage_costs: editors insert" on public.storage_costs for insert to authenticated
  with check ((select app_private.has_cap('storage.edit'))
    and exists (select 1 from public.storage_locations l where l.id = storage_id));
create policy "storage_costs: editors update" on public.storage_costs for update to authenticated
  using ((select app_private.has_cap('storage.edit'))
    and exists (select 1 from public.storage_locations l where l.id = storage_id))
  with check ((select app_private.has_cap('storage.edit')));

create policy "storage_access: read" on public.storage_access for select to authenticated
  using ((select app_private.has_cap('storage.access'))
    and exists (select 1 from public.storage_locations l where l.id = storage_id));
create policy "storage_access: editors insert" on public.storage_access for insert to authenticated
  with check ((select app_private.has_cap('storage.edit'))
    and exists (select 1 from public.storage_locations l where l.id = storage_id));
create policy "storage_access: editors update" on public.storage_access for update to authenticated
  using ((select app_private.has_cap('storage.edit'))
    and exists (select 1 from public.storage_locations l where l.id = storage_id))
  with check ((select app_private.has_cap('storage.edit')));

-- Lets the geocode server function check the caller before looking up an address.
create or replace function public.can_edit_storage()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(app_private.has_cap('storage.edit'), false);
$$;
revoke all on function public.can_edit_storage() from public, anon;
grant execute on function public.can_edit_storage() to authenticated;

-- No deletes from the app: a location is closed, not removed.
grant select, insert, update on public.storage_locations, public.storage_costs, public.storage_access to authenticated;
revoke all on public.storage_locations, public.storage_costs, public.storage_access from anon;

-- ------------------------------------------------------------------
-- History
-- ------------------------------------------------------------------
create or replace function app_private.storage_label(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(l.company, ''), l.address) from public.storage_locations l where l.id = p_id;
$$;

create or replace function app_private.history_storage_locations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lbl text := coalesce(nullif(new.company, ''), new.address);
begin
  if tg_op = 'INSERT' then
    perform app_private.log_change(new.school_id, 'storage', 'storage:company', 'Company or place', lbl, '', lbl || ' (added)');
    return new;
  end if;
  if new.school_id is distinct from old.school_id then
    perform app_private.log_change(old.school_id, 'storage', 'storage:school', 'School', lbl,
      (select s.name from public.schools s where s.id = old.school_id),
      (select s.name from public.schools s where s.id = new.school_id));
  end if;
  perform app_private.log_change(new.school_id, 'storage', 'storage:type', 'Type', lbl, old.type, new.type);
  perform app_private.log_change(new.school_id, 'storage', 'storage:company', 'Company or place', lbl, old.company, new.company);
  perform app_private.log_change(new.school_id, 'storage', 'storage:address', 'Address', lbl, old.address, new.address);
  perform app_private.log_change(new.school_id, 'storage', 'storage:city', 'City', lbl, old.city, new.city);
  perform app_private.log_change(new.school_id, 'storage', 'storage:state', 'State', lbl, old.state, new.state);
  perform app_private.log_change(new.school_id, 'storage', 'storage:zip', 'ZIP', lbl, old.zip, new.zip);
  perform app_private.log_change(new.school_id, 'storage', 'storage:size', 'Size', lbl, old.size, new.size);
  perform app_private.log_change(new.school_id, 'storage', 'storage:unit', 'Unit', lbl, old.unit, new.unit);
  perform app_private.log_change(new.school_id, 'storage', 'storage:contact', 'Location contact', lbl, old.contact, new.contact);
  perform app_private.log_change(new.school_id, 'storage', 'storage:website', 'Website', lbl, old.website, new.website);
  perform app_private.log_change(new.school_id, 'storage', 'storage:notes', 'Notes', lbl, old.notes, new.notes);
  perform app_private.log_change(new.school_id, 'storage', 'storage:status', 'Status', lbl, old.status, new.status);
  return new;
end;
$$;
create trigger storage_locations_history after insert or update on public.storage_locations
  for each row execute function app_private.history_storage_locations();

create or replace function app_private.history_storage_costs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
  old_rate text;
begin
  select sl.school_id, sl.created_at into l from public.storage_locations sl where sl.id = new.storage_id;
  if tg_op = 'INSERT' and l.created_at > now() - interval '1 minute' then
    return new; -- part of "added"
  end if;
  if tg_op = 'UPDATE' then old_rate := old.monthly_rate; end if;
  perform app_private.log_change(l.school_id, 'storage', 'storage:rate', 'Monthly rate',
    app_private.storage_label(new.storage_id), old_rate, new.monthly_rate);
  return new;
end;
$$;
create trigger storage_costs_history after insert or update on public.storage_costs
  for each row execute function app_private.history_storage_costs();

-- Codes: the history says a code changed, never what it was or is.
create or replace function app_private.history_storage_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l record;
  lbl text;
  o public.storage_access;
begin
  select sl.school_id, sl.created_at into l from public.storage_locations sl where sl.id = new.storage_id;
  if tg_op = 'INSERT' and l.created_at > now() - interval '1 minute' then
    return new; -- part of "added"
  end if;
  if tg_op = 'UPDATE' then o := old; end if;
  lbl := app_private.storage_label(new.storage_id);
  if o.gate_code is distinct from new.gate_code then
    perform app_private.log_change(l.school_id, 'storage', 'storage:gate', 'Gate code', lbl,
      case when coalesce(o.gate_code, '') <> '' then '(hidden)' else '' end, '(updated)');
  end if;
  if o.padlock is distinct from new.padlock then
    perform app_private.log_change(l.school_id, 'storage', 'storage:padlock', 'Padlock', lbl,
      case when coalesce(o.padlock, '') <> '' then '(hidden)' else '' end, '(updated)');
  end if;
  if o.account_email is distinct from new.account_email then
    perform app_private.log_change(l.school_id, 'storage', 'storage:accountEmail', 'Account email', lbl,
      case when coalesce(o.account_email, '') <> '' then '(hidden)' else '' end, '(updated)');
  end if;
  if o.account_login is distinct from new.account_login then
    perform app_private.log_change(l.school_id, 'storage', 'storage:accountLogin', 'Account login', lbl,
      case when coalesce(o.account_login, '') <> '' then '(hidden)' else '' end, '(updated)');
  end if;
  return new;
end;
$$;
create trigger storage_access_history after insert or update on public.storage_access
  for each row execute function app_private.history_storage_access();

revoke all on function
  app_private.storage_label(uuid),
  app_private.history_storage_locations(),
  app_private.history_storage_costs(),
  app_private.history_storage_access()
from public, anon, authenticated;
