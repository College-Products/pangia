-- Contracts area.

-- 1. PDF link and note for each contract period. Only roles with contract.docs see these,
--    so they live apart from the dates (same split as contact review notes).
create table public.contract_details (
  contract_id uuid primary key references public.contracts (id) on delete cascade,
  pdf_url text check (pdf_url is null or pdf_url ~* '^https://'),
  note text check (char_length(note) <= 300),
  updated_at timestamptz not null default now()
);
create trigger contract_details_touch before update on public.contract_details
  for each row execute function app_private.touch_updated_at();

alter table public.contract_details enable row level security;

create policy "contract_details: read" on public.contract_details for select to authenticated
  using ((select app_private.has_cap('contract.docs')) and exists (
    select 1 from public.contracts c where c.id = contract_id and app_private.can_see_school(c.school_id)));
create policy "contract_details: managers insert" on public.contract_details for insert to authenticated
  with check ((select app_private.is_manager()));
create policy "contract_details: managers update" on public.contract_details for update to authenticated
  using ((select app_private.is_manager())) with check ((select app_private.is_manager()));
create policy "contract_details: managers delete" on public.contract_details for delete to authenticated
  using ((select app_private.is_manager()));

grant select, insert, update, delete on public.contract_details to authenticated;
revoke all on public.contract_details from anon;

-- 2. Campus Managers see contract status, end date and type for their schools, as in today's app.
drop policy "contracts: read" on public.contracts;
create policy "contracts: read" on public.contracts for select to authenticated
  using (
    (select app_private.user_role()) in ('manager', 'customer_success', 'sales', 'finance', 'on_field', 'campus_manager')
    and app_private.can_see_school(school_id)
  );
