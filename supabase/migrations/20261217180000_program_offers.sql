-- "Your programs" card on the school portal: what each school has with us (Active) and what else we offer.
-- A School Admin can click "I'm interested" on a program they don't have. That's recorded once per school and
-- program, and posted in the school's Messages thread so the team can reach out.
-- Active is worked out from data Pangia already has. Managers can switch any program on or off by hand.

create table public.school_program_settings (
  school_id uuid not null references public.schools (id) on delete cascade,
  program text not null check (program in ('rental32', 'lease32', 'fridge', 'loft', 'beds', 'safes', 'moving')),
  active boolean not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (school_id, program)
);
alter table public.school_program_settings enable row level security;
create policy "school_program_settings: read in scope" on public.school_program_settings for select to authenticated
  using ((select app_private.can_see_school(school_id)) and (select app_private.user_role()) is not null);
grant select on public.school_program_settings to authenticated;

create table public.program_interest (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  program text not null check (program in ('rental32', 'lease32', 'fridge', 'loft', 'beds', 'safes', 'moving')),
  profile_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now(),
  unique (school_id, program)
);
alter table public.program_interest enable row level security;
create policy "program_interest: read in scope" on public.program_interest for select to authenticated
  using ((select app_private.can_see_school(school_id)) and (select app_private.user_role()) is not null);
grant select on public.program_interest to authenticated;

-- Every program, in order, with whether the school has it.
create or replace function app_private.program_offers(p_school uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with season as (
    select make_date(extract(year from current_date)::int - case when extract(month from current_date) < 3 then 1 else 0 end, 3, 1) since
  ),
  has as (
    select
      exists (select 1 from public.school_programs sp where sp.school_id = p_school and sp.program = 'rental')
        and exists (select 1 from public.school_pricing p where p.school_id = p_school and p.product ilike '%3.2%combo%') rental32,
      exists (select 1 from public.school_programs sp where sp.school_id = p_school and sp.program = 'lease')
        or exists (select 1 from public.contracts c where c.school_id = p_school and c.contract_type ilike 'lease%'
                   and (c.end_date is null or c.end_date >= current_date)) lease32,
      exists (select 1 from public.school_pricing p where p.school_id = p_school and p.product ilike '%fridge%') fridge,
      exists (select 1 from public.school_pricing p where p.school_id = p_school and p.product ilike '%loft%') loft,
      exists (select 1 from public.orders o join public.order_lines l on l.order_id = o.id, season
              where o.school_id = p_school and o.placed_on >= season.since and l.product_id = 'p-bed'
                and o.status not in ('cancelled', 'refunded', 'failed', 'pending')) beds,
      exists (select 1 from public.orders o join public.order_lines l on l.order_id = o.id, season
              where o.school_id = p_school and o.placed_on >= season.since and l.product_id = 'p-safe'
                and o.status not in ('cancelled', 'refunded', 'failed', 'pending')) safes,
      false moving
  ),
  list(sort, program, name, auto) as (
    select 1, 'rental32', 'MicroChill 3.2 Rental Program', has.rental32 from has union all
    select 2, 'lease32', 'MicroChill 3.2 Lease Program', has.lease32 from has union all
    select 3, 'fridge', 'MicroChill Fridge Rental Program', has.fridge from has union all
    select 4, 'loft', 'Custom Loft Kit Program', has.loft from has union all
    select 5, 'beds', 'Bed Frame Program', has.beds from has union all
    select 6, 'safes', 'Safe Rental Program', has.safes from has union all
    select 7, 'moving', 'Move-In and Move-Out Program', has.moving from has
  )
  select case when app_private.user_role() is null or not app_private.can_see_school(p_school) then null else
    coalesce(jsonb_agg(jsonb_build_object(
      'program', l.program, 'name', l.name, 'auto', l.auto, 'set', s.active,
      'active', coalesce(s.active, l.auto),
      'interested', i.at is not null, 'interestedAt', i.at
    ) order by l.sort), '[]'::jsonb) end
  from list l
  left join public.school_program_settings s on s.school_id = p_school and s.program = l.program
  left join public.program_interest i on i.school_id = p_school and i.program = l.program
$$;
revoke all on function app_private.program_offers(uuid) from public, anon;
grant execute on function app_private.program_offers(uuid) to authenticated;

-- School Admins: "I'm interested". Recorded once per school and program, and posted in the school's Messages thread.
create or replace function app_private.express_program_interest(p_school uuid, p_program text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := app_private.current_profile_id();
  who text;
  offer jsonb;
  added uuid;
begin
  if me is null or app_private.user_role() <> 'school_admin' or not app_private.can_see_school(p_school) then
    raise exception 'Only your school''s portal can ask about programs.' using errcode = '42501';
  end if;
  select x into offer from jsonb_array_elements(app_private.program_offers(p_school)) x where x->>'program' = p_program;
  if offer is null then raise exception 'Unknown program.' using errcode = '22023'; end if;
  if (offer->>'active')::boolean then raise exception 'You already have this program.' using errcode = '22023'; end if;

  insert into public.program_interest (school_id, program, profile_id) values (p_school, p_program, me)
  on conflict (school_id, program) do nothing returning id into added;
  if added is not null then
    select coalesce(nullif(btrim(p.full_name), ''), p.email) into who from public.profiles p where p.id = me;
    insert into public.school_messages (school_id, side, author_id, author_name, body)
    values (p_school, 'school', me, coalesce(who, ''),
      'We''re interested in the ' || (offer->>'name') || '. Please reach out to set up a meeting.');
  end if;
  return app_private.program_offers(p_school);
end;
$$;
revoke all on function app_private.express_program_interest(uuid, text) from public, anon;
grant execute on function app_private.express_program_interest(uuid, text) to authenticated;

-- Managers: switch a program on or off for a school. p_active null goes back to the automatic check.
create or replace function app_private.set_school_program(p_school uuid, p_program text, p_active boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not app_private.is_manager() then raise exception 'Only Managers can change a school''s programs.' using errcode = '42501'; end if;
  if p_program not in ('rental32', 'lease32', 'fridge', 'loft', 'beds', 'safes', 'moving') then
    raise exception 'Unknown program.' using errcode = '22023';
  end if;
  if p_active is null then
    delete from public.school_program_settings where school_id = p_school and program = p_program;
  else
    insert into public.school_program_settings (school_id, program, active, updated_by)
    values (p_school, p_program, p_active, app_private.current_profile_id())
    on conflict (school_id, program) do update set active = excluded.active, updated_by = excluded.updated_by, updated_at = now();
  end if;
  return app_private.program_offers(p_school);
end;
$$;
revoke all on function app_private.set_school_program(uuid, text, boolean) from public, anon;
grant execute on function app_private.set_school_program(uuid, text, boolean) to authenticated;

create or replace function public.program_offers(p_school uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select app_private.program_offers(p_school) $$;
create or replace function public.express_program_interest(p_school uuid, p_program text)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select app_private.express_program_interest(p_school, p_program) $$;
create or replace function public.set_school_program(p_school uuid, p_program text, p_active boolean)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select app_private.set_school_program(p_school, p_program, p_active) $$;
revoke all on function public.program_offers(uuid) from public, anon;
revoke all on function public.express_program_interest(uuid, text) from public, anon;
revoke all on function public.set_school_program(uuid, text, boolean) from public, anon;
grant execute on function public.program_offers(uuid) to authenticated;
grant execute on function public.express_program_interest(uuid, text) to authenticated;
grant execute on function public.set_school_program(uuid, text, boolean) to authenticated;
