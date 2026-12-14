-- New school onboarding checklist (the Onboarding tab) and the activity timeline (the Activity tab).

-- Hand-ticked checklist items. "_start" marks that a school is being onboarded.
-- Auto items are worked out in the app from data already in Pangia, so they are not stored here.
create table public.onboarding_items (
  school_id uuid not null references public.schools (id) on delete cascade,
  item text not null check (item in ('_start','contract','pdf','billing','tax','exempt','site','pricing','dates','klaviyo','kit','launch',
    'contact','cm','storage','logs','plan','dash','shipped','count')),
  done boolean not null default true,
  done_by text check (char_length(done_by) <= 200),
  done_at timestamptz not null default now(),
  note text check (char_length(note) <= 300),
  primary key (school_id, item)
);
alter table public.onboarding_items enable row level security;

create policy "onboarding: read" on public.onboarding_items for select to authenticated
  using ((select app_private.has_cap('onboarding')) and (select app_private.can_see_school(school_id)));
create policy "onboarding: insert" on public.onboarding_items for insert to authenticated
  with check ((select app_private.has_cap('onboarding')) and (select app_private.can_see_school(school_id)));
create policy "onboarding: update" on public.onboarding_items for update to authenticated
  using ((select app_private.has_cap('onboarding')) and (select app_private.can_see_school(school_id)))
  with check ((select app_private.has_cap('onboarding')) and (select app_private.can_see_school(school_id)));
create policy "onboarding: delete" on public.onboarding_items for delete to authenticated
  using ((select app_private.has_cap('onboarding')) and (select app_private.can_see_school(school_id)));

revoke all on public.onboarding_items from anon;
grant select, insert, update, delete on public.onboarding_items to authenticated;

-- Activity timeline. General rows (no school) show to every signed-in role, school rows to people who can see that school.
create table public.activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  school_id uuid references public.schools (id) on delete set null,
  tag text not null check (char_length(tag) between 1 and 4),
  text text not null check (char_length(text) between 1 and 500),
  actor text not null default 'Pangia' check (char_length(actor) <= 200)
);
alter table public.activity enable row level security;

create policy "activity: read" on public.activity for select to authenticated
  using ((select app_private.user_role()) is not null and (school_id is null or (select app_private.can_see_school(school_id))));

revoke all on public.activity from anon, authenticated;
grant select on public.activity to authenticated;
grant select, insert on public.activity to service_role;
create index on public.activity (at desc);
create index on public.activity (school_id, at desc);

-- People add rows only through this, so the name on each row is always the signed-in person's.
create or replace function app_private.log_activity(p_school uuid, p_tag text, p_text text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text;
begin
  if app_private.user_role() is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_school is not null and not app_private.can_see_school(p_school) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select coalesce(p.full_name, p.email) into who from public.profiles p where p.user_id = (select auth.uid());
  insert into public.activity (school_id, tag, text, actor)
  values (p_school, left(p_tag, 4), left(p_text, 500), coalesce(who, 'Pangia'));
end;
$$;
revoke all on function app_private.log_activity(uuid, text, text) from public, anon;
grant execute on function app_private.log_activity(uuid, text, text) to authenticated;

create or replace function public.log_activity(p_school uuid, p_tag text, p_text text)
returns void
language sql
security invoker
set search_path = ''
as $$ select app_private.log_activity(p_school, p_tag, p_text) $$;
revoke all on function public.log_activity(uuid, text, text) from public, anon;
grant execute on function public.log_activity(uuid, text, text) to authenticated;
