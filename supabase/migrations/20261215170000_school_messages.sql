-- School messages: one conversation per school between its School Admins and our team
-- (Managers and Customer Success). New messages are emailed by the notify-managers function.

create table public.school_messages (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools (id) on delete cascade,
  at timestamptz not null default now(),
  side text not null check (side in ('school', 'team')),
  author_id uuid references public.profiles (id) on delete set null,
  author_name text not null default '',
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  notified_at timestamptz
);
create index school_messages_school_at on public.school_messages (school_id, at desc);
create index school_messages_author on public.school_messages (author_id);
create index school_messages_unnotified on public.school_messages (at) where notified_at is null;

alter table public.school_messages enable row level security;

-- Who takes part in a school's conversation.
create or replace function app_private.can_message(p_school uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.user_role() in ('school_admin', 'manager', 'customer_success')
     and app_private.can_see_school(p_school)
$$;
revoke all on function app_private.can_message(uuid) from public, anon;
grant execute on function app_private.can_message(uuid) to authenticated;

create policy "Read own school messages" on public.school_messages
  for select to authenticated
  using ((select app_private.can_message(school_id)));

grant select on public.school_messages to authenticated;
-- The email job reads new messages and marks them sent.
grant select (id, school_id, at, side, author_id, author_name, body, notified_at) on public.school_messages to service_role;
grant update (notified_at) on public.school_messages to service_role;
-- To pick who gets each email.
grant select (id, name) on public.schools to service_role;
grant select (id, email, role, status) on public.profiles to service_role;
grant select (profile_id, school_id) on public.profile_schools to service_role;

-- Sending goes through this function, so nobody can post as someone else or for another school.
create or replace function app_private.send_message(p_school uuid, p_body text)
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
  if me is null or not app_private.can_message(p_school) then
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
  insert into public.school_messages (school_id, side, author_id, author_name, body)
  values (p_school, case when app_private.user_role() = 'school_admin' then 'school' else 'team' end, me, coalesce(who, ''), btrim(p_body))
  returning id into new_id;
  return new_id;
end;
$$;
revoke all on function app_private.send_message(uuid, text) from public, anon;
grant execute on function app_private.send_message(uuid, text) to authenticated;

create or replace function public.send_message(p_school uuid, p_body text)
returns bigint
language sql
volatile
security invoker
set search_path = ''
as $$ select app_private.send_message(p_school, p_body) $$;
revoke all on function public.send_message(uuid, text) from public, anon;
grant execute on function public.send_message(uuid, text) to authenticated;
