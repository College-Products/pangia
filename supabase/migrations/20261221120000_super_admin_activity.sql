-- Super Admin and App activity.
-- Super Admin is a switch on a Manager's profile: they stay a Manager everywhere, and also see App activity.
-- App activity records who opened which page and what they did. No student details are stored, only page and action names.

alter table public.profiles add column super_admin boolean not null default false;

-- Only a Super Admin can turn the switch on or off. Changes made by the database itself (no signed-in user) are allowed.
create or replace function app_private.guard_super_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.super_admin is distinct from old.super_admin and (select auth.uid()) is not null and not app_private.is_super_admin() then
    raise exception 'Only a Super Admin can change Super Admin access.';
  end if;
  return new;
end
$$;

create or replace function app_private.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p
                  where p.user_id = (select auth.uid()) and p.status = 'active' and p.role = 'manager' and p.super_admin)
$$;
revoke all on function app_private.is_super_admin() from public, anon;
grant execute on function app_private.is_super_admin() to authenticated;

create trigger profiles_guard_super_admin before update of super_admin on public.profiles
  for each row execute function app_private.guard_super_admin();

-- Start-up data says whether this person is a Super Admin.
create or replace function app_private.my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'email', p.email,
    'name', coalesce(p.full_name, ''),
    'role', p.role,
    'alsoCm', p.role = 'school_admin' and p.also_cm,
    'superAdmin', p.role = 'manager' and p.super_admin,
    'caps', coalesce((select jsonb_agg(c order by c) from (
               select rc.cap c from app_private.role_caps rc where rc.role = p.role
               union select 'logs' where p.role = 'school_admin' and p.also_cm) cc), '[]'::jsonb),
    'schools', coalesce((select jsonb_agg(ps.school_id) from public.profile_schools ps where ps.profile_id = p.id), '[]'::jsonb)
  )
  from public.profiles p
  where p.user_id = (select auth.uid()) and p.status = 'active'
$$;

-- ------------------------------------------------------------------
-- The events
-- ------------------------------------------------------------------
create table public.app_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  school_id uuid references public.schools (id) on delete set null,
  kind text not null check (kind in ('signin', 'view', 'action')),
  name text not null,
  detail text
);
create index app_events_at on public.app_events (at desc);
create index app_events_profile_at on public.app_events (profile_id, at desc);

alter table public.app_events enable row level security;
-- Read by Super Admins only. Nobody writes directly: events come in through track_events below.
create policy app_events_read on public.app_events for select to authenticated using (app_private.is_super_admin());

-- Takes a batch of events from the signed-in person's browser. Names are short and plain, at most 50 a call.
create or replace function app_private.track_events(p_events jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := app_private.current_profile_id();
begin
  if me is null or jsonb_typeof(p_events) <> 'array' then return; end if;
  insert into public.app_events (at, profile_id, school_id, kind, name, detail)
  select least(now(), greatest(now() - interval '1 hour', coalesce((e->>'at')::timestamptz, now()))),
         me,
         (select s.id from public.schools s where lower(s.name) = lower(e->>'school') limit 1),
         e->>'kind',
         left(regexp_replace(e->>'name', '[^A-Za-z0-9 _:./-]', '', 'g'), 60),
         nullif(left(e->>'detail', 120), '')
    from (select value e from jsonb_array_elements(p_events) limit 50) x
   where e->>'kind' in ('signin', 'view', 'action') and coalesce(e->>'name', '') <> '';
end
$$;
revoke all on function app_private.track_events(jsonb) from public, anon;
grant execute on function app_private.track_events(jsonb) to authenticated;

create or replace function public.track_events(p_events jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$ select app_private.track_events(p_events) $$;
revoke all on function public.track_events(jsonb) from public, anon;
grant execute on function public.track_events(jsonb) to authenticated;

-- ------------------------------------------------------------------
-- The App activity page: one call with everything it shows.
-- Times are grouped in Eastern time, where the team works.
-- ------------------------------------------------------------------
create or replace function app_private.app_activity(p_days int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  since timestamptz;
  out jsonb;
begin
  if not app_private.is_super_admin() then raise exception 'App activity is for Super Admins only.'; end if;
  since := case when p_days <= 1 then date_trunc('day', now() at time zone 'America/New_York') at time zone 'America/New_York'
                else now() - make_interval(days => least(p_days, 180)) end;
  with ev as (
    select e.*, (e.at at time zone 'America/New_York') as local_at from public.app_events e where e.at >= since
  ),
  ppl as (
    select p.id, coalesce(nullif(p.full_name, ''), p.email) as name, p.email, p.role::text as role, p.status, p.user_id is not null as signed_up,
           (select string_agg(s.name, ', ' order by s.name) from public.profile_schools ps join public.schools s on s.id = ps.school_id where ps.profile_id = p.id) as schools
      from public.profiles p
  ),
  per as (
    select ev.profile_id,
           count(*) filter (where kind = 'view') as views,
           count(*) filter (where kind = 'action') as actions,
           count(distinct local_at::date) as days,
           max(at) as last_at
      from ev group by 1
  ),
  top_page as (
    select distinct on (profile_id) profile_id, name from ev where kind = 'view' group by profile_id, name order by profile_id, count(*) desc
  ),
  top_action as (
    select distinct on (profile_id) profile_id, name from ev where kind = 'action' group by profile_id, name order by profile_id, count(*) desc
  ),
  ever as (select profile_id, max(at) as last_at from public.app_events group by 1)
  select jsonb_build_object(
    'since', since,
    'totals', (select jsonb_build_object('people', count(distinct profile_id), 'views', count(*) filter (where kind = 'view'),
                       'actions', count(*) filter (where kind = 'action'), 'signins', count(*) filter (where kind = 'signin'),
                       'schoolPeople', count(distinct profile_id) filter (where profile_id in (select id from ppl where role in ('school_admin', 'campus_manager')))) from ev),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', ppl.id, 'name', ppl.name, 'email', ppl.email, 'role', ppl.role, 'schools', ppl.schools,
                       'views', per.views, 'actions', per.actions, 'days', per.days, 'last', per.last_at,
                       'topPage', tp.name, 'topAction', ta.name) order by per.last_at desc)
                       from per join ppl on ppl.id = per.profile_id left join top_page tp on tp.profile_id = per.profile_id left join top_action ta on ta.profile_id = per.profile_id), '[]'::jsonb),
    'quiet', coalesce((select jsonb_agg(jsonb_build_object('name', ppl.name, 'email', ppl.email, 'role', ppl.role, 'schools', ppl.schools, 'last', ever.last_at, 'signedUp', ppl.signed_up) order by ever.last_at nulls first, ppl.name)
                       from ppl left join ever on ever.profile_id = ppl.id
                      where ppl.status = 'active' and (ever.last_at is null or ever.last_at < now() - interval '14 days')), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'people', n, 'events', c) order by d)
                       from (select local_at::date d, count(distinct profile_id) n, count(*) c from ev group by 1) x), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('dow', dw, 'hour', hr, 'n', c))
                       from (select extract(isodow from local_at)::int dw, extract(hour from local_at)::int hr, count(*) c from ev group by 1, 2) x), '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', c, 'people', n) order by c desc)
                       from (select name, count(*) c, count(distinct profile_id) n from ev where kind = 'view' group by 1 order by 2 desc limit 12) x), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', c, 'people', n) order by c desc)
                       from (select name, count(*) c, count(distinct profile_id) n from ev where kind = 'action' group by 1 order by 2 desc limit 12) x), '[]'::jsonb),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'people', n, 'events', c) order by c desc)
                       from (select ppl.role, count(distinct ev.profile_id) n, count(*) c from ev join ppl on ppl.id = ev.profile_id group by 1) x), '[]'::jsonb),
    'schools', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'people', n, 'events', c, 'last', l) order by c desc)
                       from (select ev.school_id, count(distinct ev.profile_id) n, count(*) c, max(ev.at) l from ev where ev.school_id is not null group by 1 order by 3 desc limit 15) x
                       join public.schools s on s.id = x.school_id), '[]'::jsonb),
    'feed', coalesce((select jsonb_agg(jsonb_build_object('at', f.at, 'pid', f.profile_id, 'name', ppl.name, 'role', ppl.role, 'kind', f.kind, 'what', f.name, 'detail', f.detail, 'school', s.name) order by f.at desc)
                       from (select * from ev order by at desc limit 60) f join ppl on ppl.id = f.profile_id left join public.schools s on s.id = f.school_id), '[]'::jsonb)
  ) into out;
  return out;
end
$$;
revoke all on function app_private.app_activity(int) from public, anon;
grant execute on function app_private.app_activity(int) to authenticated;

create or replace function public.app_activity(p_days int)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.app_activity(p_days) $$;
revoke all on function public.app_activity(int) from public, anon;
grant execute on function public.app_activity(int) to authenticated;

-- One person's timeline, for the detail view.
create or replace function app_private.person_activity(p_profile uuid, p_days int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_super_admin() then raise exception 'App activity is for Super Admins only.'; end if;
  return jsonb_build_object(
    'pages', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', c) order by c desc) from (
               select name, count(*) c from public.app_events where profile_id = p_profile and kind = 'view' and at >= now() - make_interval(days => least(p_days, 180)) group by 1 order by 2 desc limit 8) x), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', c) order by c desc) from (
               select name, count(*) c from public.app_events where profile_id = p_profile and kind = 'action' and at >= now() - make_interval(days => least(p_days, 180)) group by 1 order by 2 desc limit 8) x), '[]'::jsonb),
    'feed', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'what', e.name, 'detail', e.detail, 'school', s.name) order by e.at desc) from (
               select * from public.app_events where profile_id = p_profile order by at desc limit 80) e left join public.schools s on s.id = e.school_id), '[]'::jsonb)
  );
end
$$;
revoke all on function app_private.person_activity(uuid, int) from public, anon;
grant execute on function app_private.person_activity(uuid, int) to authenticated;

create or replace function public.person_activity(p_profile uuid, p_days int)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.person_activity(p_profile, p_days) $$;
revoke all on function public.person_activity(uuid, int) from public, anon;
grant execute on function public.person_activity(uuid, int) to authenticated;

-- Keep 180 days of activity.
select cron.schedule('trim-app-events', '15 4 * * *', $$delete from public.app_events where at < now() - interval '180 days'$$);
