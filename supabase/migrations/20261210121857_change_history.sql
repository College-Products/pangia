-- Change history (the History tab). Rows are written by triggers inside the database,
-- so a change cannot be saved without being recorded. Nobody can edit or delete history from the app.

create table public.change_history (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  school_id uuid references public.schools (id) on delete set null,
  school_name text,
  -- reg (registered info), contract, contact or storage. Decides who can read the row.
  kind text not null check (kind in ('reg', 'contract', 'contact', 'storage')),
  -- Same keys as the History tab, for example contract:end, contact:email, moveIn.
  field_key text not null,
  field_label text not null,
  -- What the change is about, for example the contact's name.
  subject text,
  old_value text,
  new_value text,
  actor_id uuid references auth.users (id) on delete set null,
  actor_name text,
  actor_email text,
  undone boolean not null default false,
  source text not null default 'pangia' check (source in ('pangia', 'sheets'))
);
create index change_history_school_kind_at on public.change_history (school_id, kind, at desc);

alter table public.change_history enable row level security;

create policy "change_history: read" on public.change_history for select to authenticated
  using (
    app_private.can_see_school(school_id)
    and case kind
      when 'reg' then (select app_private.user_role()) in ('manager', 'school_admin')
      when 'contract' then (select app_private.has_cap('contract.docs'))
      when 'contact' then (select app_private.has_cap('contacts.edit'))
      when 'storage' then (select app_private.has_cap('storage.edit'))
      else false
    end
  );

grant select on public.change_history to authenticated;
revoke all on public.change_history from anon;

-- ------------------------------------------------------------------
-- Writing history
-- ------------------------------------------------------------------
create or replace function app_private.log_change(
  p_school uuid, p_kind text, p_key text, p_label text, p_subject text, p_old text, p_new text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  who_name text;
  who_email text;
begin
  if p_old is not distinct from p_new then
    return;
  end if;
  select coalesce(p.full_name, p.email), p.email into who_name, who_email
    from public.profiles p where p.user_id = (select auth.uid());
  insert into public.change_history (school_id, school_name, kind, field_key, field_label, subject, old_value, new_value, actor_id, actor_name, actor_email)
  values (p_school, (select s.name from public.schools s where s.id = p_school), p_kind, p_key, p_label, p_subject,
          coalesce(p_old, ''), coalesce(p_new, ''), (select auth.uid()), coalesce(who_name, 'Pangia'), who_email);
end;
$$;

-- Contacts
create or replace function app_private.history_contacts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform app_private.log_change(new.school_id, 'contact', 'contact:name', 'Name', new.name, '', new.name || ' (added)');
    return new;
  end if;
  if new.school_id is distinct from old.school_id then
    perform app_private.log_change(old.school_id, 'contact', 'contact:school', 'School', new.name,
      (select s.name from public.schools s where s.id = old.school_id),
      (select s.name from public.schools s where s.id = new.school_id));
  end if;
  perform app_private.log_change(new.school_id, 'contact', 'contact:role', 'Role', new.name, initcap(old.role::text), initcap(new.role::text));
  perform app_private.log_change(new.school_id, 'contact', 'contact:name', 'Name', new.name, old.name, new.name);
  perform app_private.log_change(new.school_id, 'contact', 'contact:title', 'Title', new.name, old.title, new.title);
  perform app_private.log_change(new.school_id, 'contact', 'contact:email', 'Email', new.name, old.email, new.email);
  perform app_private.log_change(new.school_id, 'contact', 'contact:phone', 'Phone', new.name, old.phone, new.phone);
  perform app_private.log_change(new.school_id, 'contact', 'contact:status', 'Status', new.name, initcap(old.status::text), initcap(new.status::text));
  return new;
end;
$$;
create trigger contacts_history after insert or update on public.contacts
  for each row execute function app_private.history_contacts();

-- Review notes: clearing one means the contact was reviewed.
create or replace function app_private.history_contact_reviews()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
begin
  select ct.school_id, ct.name into c from public.contacts ct where ct.id = coalesce(new.contact_id, old.contact_id);
  if c.school_id is null then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    perform app_private.log_change(c.school_id, 'contact', 'contact:review', 'Review note', c.name, old.note, 'Reviewed');
  elsif tg_op = 'UPDATE' then
    perform app_private.log_change(c.school_id, 'contact', 'contact:review', 'Review note', c.name, old.note, new.note);
  else
    perform app_private.log_change(c.school_id, 'contact', 'contact:review', 'Review note', c.name, '', new.note);
  end if;
  return coalesce(new, old);
end;
$$;
create trigger contact_reviews_history after insert or update or delete on public.contact_reviews
  for each row execute function app_private.history_contact_reviews();

-- Contracts
create or replace function app_private.history_contracts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform app_private.log_change(new.school_id, 'contract', 'contract:end', 'Contract end', null, '',
      coalesce(new.end_date::text, '') || ' (new ' || lower(coalesce(new.contract_type, 'contract')) || ' contract added)');
    return new;
  end if;
  perform app_private.log_change(new.school_id, 'contract', 'contract:start', 'Contract start', null, old.start_date::text, new.start_date::text);
  perform app_private.log_change(new.school_id, 'contract', 'contract:end', 'Contract end', null, old.end_date::text, new.end_date::text);
  perform app_private.log_change(new.school_id, 'contract', 'contract:type', 'Contract type', null, old.contract_type, new.contract_type);
  return new;
end;
$$;
create trigger contracts_history after insert or update on public.contracts
  for each row execute function app_private.history_contracts();

create or replace function app_private.history_contract_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  old_pdf text;
  old_note text;
begin
  select ct.school_id, ct.created_at into c from public.contracts ct where ct.id = new.contract_id;
  if tg_op = 'INSERT' then
    -- Details saved together with a brand-new contract are part of "contract added".
    if c.created_at > now() - interval '1 minute' then
      return new;
    end if;
  else
    old_pdf := old.pdf_url;
    old_note := old.note;
  end if;
  perform app_private.log_change(c.school_id, 'contract', 'contract:pdf', 'Contract PDF link', null, old_pdf, new.pdf_url);
  perform app_private.log_change(c.school_id, 'contract', 'contract:note', 'Contract note', null, old_note, new.note);
  return new;
end;
$$;
create trigger contract_details_history after insert or update on public.contract_details
  for each row execute function app_private.history_contract_details();

-- Registered info (keys match REG_FIELDS in Code.gs, so undo can work the same way later)
create or replace function app_private.history_registered_info()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.school_registered_info;
begin
  if tg_op = 'UPDATE' then o := old; end if;
  perform app_private.log_change(new.school_id, 'reg', 'office', 'Office name', null, o.office_name, new.office_name);
  perform app_private.log_change(new.school_id, 'reg', 'contact', 'Primary contact', null, o.primary_contact, new.primary_contact);
  perform app_private.log_change(new.school_id, 'reg', 'title', 'Title', null, o.title, new.title);
  perform app_private.log_change(new.school_id, 'reg', 'email', 'Email', null, o.email, new.email);
  perform app_private.log_change(new.school_id, 'reg', 'phone', 'Phone', null, o.phone, new.phone);
  perform app_private.log_change(new.school_id, 'reg', 'address', 'Mailing address for print materials', null, o.mailing_address, new.mailing_address);
  perform app_private.log_change(new.school_id, 'reg', 'moveIn', 'Fall move-in', null, o.fall_move_in::text, new.fall_move_in::text);
  perform app_private.log_change(new.school_id, 'reg', 'moveOut', 'Spring move-out', null, o.spring_move_out::text, new.spring_move_out::text);
  perform app_private.log_change(new.school_id, 'reg', 'notes', 'Notes for College Products', null, o.notes, new.notes);
  return new;
end;
$$;
create trigger school_registered_info_history after insert or update on public.school_registered_info
  for each row execute function app_private.history_registered_info();

revoke all on function
  app_private.log_change(uuid, text, text, text, text, text, text),
  app_private.history_contacts(),
  app_private.history_contact_reviews(),
  app_private.history_contracts(),
  app_private.history_contract_details(),
  app_private.history_registered_info()
from public, anon, authenticated;
