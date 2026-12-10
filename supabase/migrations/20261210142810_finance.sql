-- Finance: lease billing, invoices, tax exemptions, tax states and the filing log
-- (the Billing Terms, Billing Customers, Invoices, Tax Exemptions, Tax States and Tax Filing Log tabs).
-- Finance and Managers only, like the Finance cap in Code.gs.

-- ------------------------------------------------------------------
-- Billing contacts per school (QuickBooks name, who the invoice goes to)
-- ------------------------------------------------------------------
create table public.billing_customers (
  school_id uuid primary key references public.schools (id) on delete cascade,
  qb_name text check (char_length(qb_name) <= 120),
  bill_to_name text check (char_length(bill_to_name) <= 120),
  bill_to_email text check (bill_to_email is null or bill_to_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  default_terms text check (default_terms in ('Due on receipt', 'Net 15', 'Net 30', 'Net 45', 'Net 60')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create trigger billing_customers_touch before update on public.billing_customers
  for each row execute function app_private.touch_updated_at();

-- ------------------------------------------------------------------
-- Billing terms: one per lease contract
-- ------------------------------------------------------------------
create table public.billing_terms (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null unique references public.contracts (id) on delete cascade,
  school_id uuid not null references public.schools (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  frequency text not null default 'Annual' check (frequency in ('Monthly', 'Quarterly', 'Per semester', 'Annual', 'One-time')),
  first_bill date not null,
  terms text not null default 'Net 30' check (terms in ('Due on receipt', 'Net 15', 'Net 30', 'Net 45', 'Net 60')),
  item text not null default 'Lease payment' check (char_length(item) <= 80),
  po text check (char_length(po) <= 60),
  memo text check (char_length(memo) <= 300),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create index on public.billing_terms (school_id);
create trigger billing_terms_touch before update on public.billing_terms
  for each row execute function app_private.touch_updated_at();

-- ------------------------------------------------------------------
-- Invoices. Numbered PG-0001, PG-0002... by the database, so two people can't get the same number.
-- school_name is kept too, because some lease customers aren't in the directory yet.
-- ------------------------------------------------------------------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  school_id uuid references public.schools (id) on delete set null,
  school_name text not null check (char_length(school_name) <= 200),
  customer text check (char_length(customer) <= 120),
  type text not null default 'Product sale' check (type in ('Lease payment', 'Service', 'Product sale')),
  po text check (char_length(po) <= 60),
  invoice_date date not null,
  due_date date,
  terms text not null default 'Net 30' check (terms in ('Due on receipt', 'Net 15', 'Net 30', 'Net 45', 'Net 60')),
  -- [{ item, description, qty, rate }]
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 40),
  subtotal numeric(12, 2) not null default 0,
  taxable boolean not null default false,
  tax_rate numeric(6, 3) not null default 0 check (tax_rate between 0 and 30),
  tax numeric(12, 2) not null default 0,
  total numeric(12, 2) not null default 0,
  status text not null default 'Draft' check (status in ('Draft', 'Ready', 'In QuickBooks', 'Paid', 'Void')),
  qb_number text check (char_length(qb_number) <= 40),
  sent_at date,
  paid_at date,
  memo text check (char_length(memo) <= 500),
  period text check (char_length(period) <= 60),
  terms_id uuid references public.billing_terms (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text,
  updated_at timestamptz not null default now()
);
create index on public.invoices (school_id);
create index on public.invoices (invoice_date);
-- A lease period can only be invoiced once (a voided invoice doesn't count).
create unique index invoices_one_per_lease_period on public.invoices (terms_id, period)
  where terms_id is not null and status <> 'Void';
create trigger invoices_touch before update on public.invoices
  for each row execute function app_private.touch_updated_at();

create or replace function app_private.invoice_ref()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ref is null or new.ref = '' then
    perform pg_advisory_xact_lock(hashtext('pangia_invoice_ref'));
    select 'PG-' || lpad((coalesce(max((substring(ref from '^PG-(\d+)$'))::int), 0) + 1)::text, 4, '0')
      into new.ref from public.invoices;
  end if;
  return new;
end;
$$;
create trigger invoices_ref before insert on public.invoices
  for each row execute function app_private.invoice_ref();

-- ------------------------------------------------------------------
-- Tax exemption certificates, one per school
-- ------------------------------------------------------------------
create table public.tax_exemptions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid references public.schools (id) on delete cascade,
  school_name text not null check (char_length(school_name) <= 200),
  state text check (char_length(state) <= 40),
  status text not null default 'Requested' check (status in ('Exempt', 'Requested', 'Not exempt')),
  certificate_link text check (certificate_link is null or certificate_link ~* '^https://'),
  -- A state exemption certificate number. Never a TIN, EIN or SSN (see CLAUDE.md).
  exemption_number text check (char_length(exemption_number) <= 60),
  expires date,
  notes text check (char_length(notes) <= 500),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
create unique index tax_exemptions_one_per_school on public.tax_exemptions (lower(school_name));
create trigger tax_exemptions_touch before update on public.tax_exemptions
  for each row execute function app_private.touch_updated_at();

-- ------------------------------------------------------------------
-- States we file sales tax in, and the filing log
-- ------------------------------------------------------------------
create table public.tax_states (
  state char(2) primary key check (state ~ '^[A-Z]{2}$'),
  registered boolean not null default true,
  frequency text not null default 'Monthly' check (frequency in ('Monthly', 'Quarterly', 'Annual')),
  due_day int not null default 20 check (due_day between 1 and 31),
  notes text check (char_length(notes) <= 300)
);

create table public.tax_filings (
  id uuid primary key default gen_random_uuid(),
  state char(2) not null check (state ~ '^[A-Z]{2}$'),
  period text not null check (char_length(period) <= 20),   -- 2026-11, 2026-Q4 or 2026
  filed_on date not null,
  amount numeric(12, 2) not null default 0,
  confirmation text check (char_length(confirmation) <= 80),
  notes text check (char_length(notes) <= 300),
  filed_by uuid references auth.users (id) on delete set null,
  filed_by_name text,
  created_at timestamptz not null default now(),
  unique (state, period)
);

-- ------------------------------------------------------------------
-- Row-level security: the finance cap (Managers have every cap)
-- ------------------------------------------------------------------
alter table public.billing_customers enable row level security;
alter table public.billing_terms enable row level security;
alter table public.invoices enable row level security;
alter table public.tax_exemptions enable row level security;
alter table public.tax_states enable row level security;
alter table public.tax_filings enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['billing_customers', 'billing_terms', 'invoices', 'tax_exemptions', 'tax_states', 'tax_filings'] loop
    execute format('create policy "%1$s: finance reads" on public.%1$I for select to authenticated using ((select app_private.has_cap(''finance'')))', t);
    execute format('create policy "%1$s: finance inserts" on public.%1$I for insert to authenticated with check ((select app_private.has_cap(''finance'')))', t);
    execute format('create policy "%1$s: finance updates" on public.%1$I for update to authenticated using ((select app_private.has_cap(''finance''))) with check ((select app_private.has_cap(''finance'')))', t);
  end loop;
end;
$$;
-- Deleting: only a tax state (removed from the list) and a filing (undone). Invoices are voided, not deleted.
create policy "tax_states: finance deletes" on public.tax_states for delete to authenticated
  using ((select app_private.has_cap('finance')));
create policy "tax_filings: finance deletes" on public.tax_filings for delete to authenticated
  using ((select app_private.has_cap('finance')));

grant select, insert, update on public.billing_customers, public.billing_terms, public.invoices,
  public.tax_exemptions, public.tax_states, public.tax_filings to authenticated;
grant delete on public.tax_states, public.tax_filings to authenticated;
revoke all on public.billing_customers, public.billing_terms, public.invoices,
  public.tax_exemptions, public.tax_states, public.tax_filings from anon;

revoke all on function app_private.invoice_ref() from public, anon, authenticated;
