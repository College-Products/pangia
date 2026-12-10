-- Schema changes found while checking the Google Sheets exports.

-- Locations has a third program type.
alter type public.program_type add value if not exists 'purchase';

-- School Profile columns not covered yet.
alter table public.schools
  add column attention text,
  add column rack_card_in_stock boolean,
  add column poster_in_stock boolean,
  add column rack_card_shipped boolean,
  add column poster_shipped boolean;

comment on column public.schools.partner_status is 'Active, Verify or Former';
comment on column public.schools.attention is 'The "Attn:" line for mail to the school';

-- Contract Docs records Signed as Yes or blank, not a date.
alter table public.contract_documents drop column signed;
alter table public.contract_documents add column signed boolean not null default false;

-- Sales tax per school (the School Tax tab). Finance and Managers only.
create table public.school_tax (
  school_id uuid primary key references public.schools (id) on delete cascade,
  state text,
  tax_rate numeric(6, 3) check (tax_rate is null or (tax_rate >= 0 and tax_rate < 100)),
  notes text,
  updated_at timestamptz not null default now()
);
create trigger school_tax_touch before update on public.school_tax
  for each row execute function app_private.touch_updated_at();

alter table public.school_tax enable row level security;

create policy "school_tax: finance reads" on public.school_tax for select to authenticated
  using ((select app_private.has_cap('finance')) and app_private.can_see_school(school_id));
create policy "school_tax: managers insert" on public.school_tax for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "school_tax: managers update" on public.school_tax for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "school_tax: managers delete" on public.school_tax for delete to authenticated
  using ((select app_private.is_manager()));

grant select, insert, update, delete on public.school_tax to authenticated;
revoke all on public.school_tax from anon;
