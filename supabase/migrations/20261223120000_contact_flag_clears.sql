-- A review flag about a contact's email goes away once the name or email is corrected.
-- Before, it stayed until someone also ticked "Mark as reviewed". Flags about anything else still need the tick.
create function app_private.clear_fixed_contact_flag()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.contact_reviews r where r.contact_id = new.id and r.note ilike '%email%';
  return new;
end;
$$;
revoke all on function app_private.clear_fixed_contact_flag() from public, anon, authenticated;

create trigger contacts_clear_fixed_flag after update of name, email on public.contacts
  for each row when (lower(btrim(old.email)) is distinct from lower(btrim(new.email)) or btrim(old.name) is distinct from btrim(new.name))
  execute function app_private.clear_fixed_contact_flag();

-- The one flag left behind: the misspelled email it names is no longer the contact's email.
delete from public.contact_reviews r using public.contacts c
where c.id = r.contact_id and c.updated_by is not null
  and r.note ~ '^Email ''[^''@]+@'' doesn''t match the name'
  and lower(split_part(c.email, '@', 1)) <> lower(substring(r.note from '^Email ''([^''@]+)@'''));
