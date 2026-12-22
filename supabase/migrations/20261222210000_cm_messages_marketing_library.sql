-- 1. Campus Managers can message Managers. Each school has two separate conversations:
--    'school' (School Admins and our team, as before) and 'cm' (that school's Campus Managers and Managers).
alter table public.school_messages add column channel text not null default 'school' check (channel in ('school', 'cm'));
create index school_messages_channel on public.school_messages (school_id, channel, at desc);
grant select (channel) on public.school_messages to service_role;

create or replace function app_private.can_message_in(p_school uuid, p_channel text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_channel
    when 'school' then app_private.can_message(p_school)
    when 'cm' then coalesce(app_private.user_role() in ('campus_manager', 'manager'), false) and app_private.can_see_school(p_school)
    else false end
$$;
revoke all on function app_private.can_message_in(uuid, text) from public, anon;
grant execute on function app_private.can_message_in(uuid, text) to authenticated;

drop policy "Read own school messages" on public.school_messages;
create policy "Read own conversations" on public.school_messages
  for select to authenticated
  using ((select app_private.can_message_in(school_id, channel)));

drop function public.send_message(uuid, text);
drop function app_private.send_message(uuid, text);
create function app_private.send_message(p_school uuid, p_body text, p_channel text)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := app_private.current_profile_id();
  who text;
  new_id bigint;
begin
  if me is null or not coalesce(app_private.can_message_in(p_school, p_channel), false) then
    raise exception 'You cannot send messages for this school.';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 then
    raise exception 'Type a message first.';
  end if;
  if char_length(btrim(p_body)) > 4000 then
    raise exception 'Messages can be up to 4,000 characters.';
  end if;
  if (select count(*) from public.school_messages m where m.author_id = me and m.at > now() - interval '1 hour') >= 30 then
    raise exception 'That is a lot of messages in one hour. Please try again later.';
  end if;
  select coalesce(nullif(btrim(p.full_name), ''), p.email) into who from public.profiles p where p.id = me;
  insert into public.school_messages (school_id, channel, side, author_id, author_name, body)
  values (p_school, p_channel, case when app_private.user_role() in ('school_admin', 'campus_manager') then 'school' else 'team' end, me, coalesce(who, ''), btrim(p_body))
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function app_private.send_message(uuid, text, text) from public, anon;
grant execute on function app_private.send_message(uuid, text, text) to authenticated;
create function public.send_message(p_school uuid, p_body text, p_channel text default 'school')
returns bigint
language sql
volatile
security invoker
set search_path = ''
as $$ select app_private.send_message(p_school, p_body, p_channel) $$;
revoke all on function public.send_message(uuid, text, text) from public, anon;
grant execute on function public.send_message(uuid, text, text) to authenticated;

-- 2. School Admins can reorder marketing material. Managers get an email (notify-managers).
create table public.marketing_requests (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools (id) on delete cascade,
  at timestamptz not null default now(),
  requested_by uuid references public.profiles (id) on delete set null,
  requested_by_name text not null default '',
  rack_cards integer not null default 0 check (rack_cards between 0 and 10000),
  posters integer not null default 0 check (posters between 0 and 10000),
  other_qty integer not null default 0 check (other_qty between 0 and 10000),
  other_item text not null default '' check (char_length(other_item) <= 200),
  note text not null default '' check (char_length(note) <= 1000),
  notified_at timestamptz,
  check (rack_cards + posters + other_qty > 0),
  check (other_qty = 0 or btrim(other_item) <> '')
);
create index marketing_requests_school on public.marketing_requests (school_id, at desc);
create index marketing_requests_by on public.marketing_requests (requested_by);
alter table public.marketing_requests enable row level security;
create policy "Read own school requests" on public.marketing_requests for select to authenticated
  using ((select app_private.user_role()) in ('school_admin', 'manager') and (select app_private.can_see_school(school_id)));
revoke all on public.marketing_requests from public, anon, authenticated;
grant select on public.marketing_requests to authenticated;
grant select on public.marketing_requests to service_role;
grant update (notified_at) on public.marketing_requests to service_role;

create function app_private.request_marketing(p_school uuid, p_rack integer, p_posters integer, p_other integer, p_other_item text, p_note text)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := app_private.current_profile_id();
  who text;
  new_id bigint;
begin
  if me is null or not coalesce(app_private.user_role() = 'school_admin' and app_private.can_see_school(p_school), false) then
    raise exception 'Only School Admins can request marketing material for their school.';
  end if;
  if least(coalesce(p_rack, 0), coalesce(p_posters, 0), coalesce(p_other, 0)) < 0 or greatest(coalesce(p_rack, 0), coalesce(p_posters, 0), coalesce(p_other, 0)) > 10000 then
    raise exception 'Quantities can be from 0 to 10,000.';
  end if;
  if coalesce(p_rack, 0) + coalesce(p_posters, 0) + coalesce(p_other, 0) = 0 then
    raise exception 'Pick a quantity for at least one item.';
  end if;
  if coalesce(p_other, 0) > 0 and btrim(coalesce(p_other_item, '')) = '' then
    raise exception 'Tell us what the other item is.';
  end if;
  if (select count(*) from public.marketing_requests m where m.requested_by = me and m.at > now() - interval '1 day') >= 10 then
    raise exception 'That is a lot of requests in one day. Please send us a message instead.';
  end if;
  select coalesce(nullif(btrim(p.full_name), ''), p.email) into who from public.profiles p where p.id = me;
  insert into public.marketing_requests (school_id, requested_by, requested_by_name, rack_cards, posters, other_qty, other_item, note)
  values (p_school, me, coalesce(who, ''), coalesce(p_rack, 0), coalesce(p_posters, 0), coalesce(p_other, 0),
          case when coalesce(p_other, 0) > 0 then left(btrim(p_other_item), 200) else '' end, left(btrim(coalesce(p_note, '')), 1000))
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function app_private.request_marketing(uuid, integer, integer, integer, text, text) from public, anon;
grant execute on function app_private.request_marketing(uuid, integer, integer, integer, text, text) to authenticated;
create function public.request_marketing(p_school uuid, p_rack integer, p_posters integer, p_other integer, p_other_item text, p_note text)
returns bigint
language sql
volatile
security invoker
set search_path = ''
as $$ select app_private.request_marketing(p_school, p_rack, p_posters, p_other, p_other_item, p_note) $$;
revoke all on function public.request_marketing(uuid, integer, integer, integer, text, text) from public, anon;
grant execute on function public.request_marketing(uuid, integer, integer, integer, text, text) to authenticated;

-- 3. Campus Managers only see library files tagged with one of their schools ("school:Name"),
--    and guides shared with Campus Managers by name.
create function app_private.asset_for_my_school(p_tags text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select regexp_replace(replace(lower(s.name), '&', 'and'), '[^a-z0-9]', '', 'g') as k
      from public.profile_schools ps join public.schools s on s.id = ps.school_id
     where ps.profile_id = app_private.current_profile_id()
    union
    select a.alias_key from public.profile_schools ps join public.school_aliases a on a.school_id = ps.school_id
     where ps.profile_id = app_private.current_profile_id()
  )
  select exists (
    select 1 from unnest(string_to_array(coalesce(p_tags, ''), ',')) t
     where t ~* '^\s*school:'
       and regexp_replace(replace(lower(regexp_replace(t, '^\s*school:', '', 'i')), '&', 'and'), '[^a-z0-9]', '', 'g') in (select k from mine))
$$;
revoke all on function app_private.asset_for_my_school(text) from public, anon;
grant execute on function app_private.asset_for_my_school(text) to authenticated;

drop policy "assets: read by role" on public.assets;
create policy "assets: read by role" on public.assets for select to authenticated
  using ((select app_private.has_cap('assets')) and (
    (select app_private.is_manager())
    or (status = 'Active' and case when (select app_private.user_role()) = 'campus_manager'
          then 'campus_manager' = any (access) or (cardinality(access) = 0 and app_private.asset_for_my_school(tags))
          else cardinality(access) = 0 or (select app_private.user_role()) = any (access) end)));
