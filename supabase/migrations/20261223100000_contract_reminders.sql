-- Contract renewal reminders from Pangia's own contracts (sendRenewalReminders in Code.gs read the old Google Sheet).
-- 60 and 30 days before a contract ends, notify-managers emails active Super Admins only. Nothing goes to schools.

create table public.contract_reminders (
  contract_id uuid not null references public.contracts (id) on delete cascade,
  end_date date not null,
  days int not null check (days in (30, 60)),
  sent_at timestamptz not null default now(),
  primary key (contract_id, end_date, days)
);
alter table public.contract_reminders enable row level security;
revoke all on public.contract_reminders from public, anon, authenticated;
grant select, insert, delete on public.contract_reminders to service_role;

-- Only the email job (service role) may call this. It runs as owner because that role cannot read contracts.
-- Reminders due now, from 8am New York time. A contract that has already been renewed (one that follows on
-- within 31 days, as on the Contracts page) is left out. New dates on a contract start its reminders again.
create function public.contract_reminders_due(p_now timestamptz default now())
returns table (contract_id uuid, school_id uuid, school text, end_date date, days int, days_left int)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (select (p_now at time zone 'America/New_York')::date as today, extract(hour from p_now at time zone 'America/New_York') as hr),
  c as (
    select k.id, k.school_id, k.end_date, k.end_date - t.today as left_days, case when k.end_date - t.today <= 30 then 30 else 60 end as mark
    from public.contracts k cross join t
    where t.hr >= 8 and k.end_date - t.today between 1 and 60 and (k.start_date is null or k.start_date <= t.today)
      and not exists (select 1 from public.contracts n where n.school_id = k.school_id and n.id <> k.id
                        and n.end_date > k.end_date and n.start_date <= k.end_date + 31)
  )
  select c.id, c.school_id, s.name, c.end_date, c.mark, c.left_days
  from c join public.schools s on s.id = c.school_id
  where not exists (select 1 from public.contract_reminders r where r.contract_id = c.id and r.end_date = c.end_date and r.days = c.mark)
  order by c.end_date, s.name;
$$;
revoke all on function public.contract_reminders_due(timestamptz) from public, anon, authenticated;
grant execute on function public.contract_reminders_due(timestamptz) to service_role;

-- So the email job can pick out Super Admins.
grant select (super_admin) on public.profiles to service_role;

-- Reminders the old system already emailed, so they are not sent twice.
insert into public.contract_reminders (contract_id, end_date, days, sent_at)
select k.id, k.end_date, substring(a.text from '^(\d+)')::int, min(a.at)
from public.activity a join public.contracts k on k.school_id = a.school_id and k.end_date between a.at::date and a.at::date + 61
where a.text ~ '^(30|60)-day renewal reminder emailed'
group by 1, 2, 3;
