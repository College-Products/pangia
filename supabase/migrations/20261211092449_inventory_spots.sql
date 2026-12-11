-- Storage spot names for the Inventory screens. Inventory roles (like Sales) can't read
-- storage_locations, so this hands back only the name, type, school and status of each
-- spot, never costs, codes or contacts. Anyone without Inventory access is refused.

create or replace function app_private.inventory_spots()
returns table (id uuid, label text, type text, school_id uuid, status text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_cap('inventory') then
    raise exception 'Your role cannot open Inventory.';
  end if;
  return query
  select s.id, coalesce(nullif(s.company, ''), nullif(s.address, ''), 'Storage'), s.type, s.school_id, s.status, s.created_at
  from public.storage_locations s;
end;
$$;
revoke all on function app_private.inventory_spots() from public, anon;
grant execute on function app_private.inventory_spots() to authenticated;

create or replace function public.inventory_spots()
returns table (id uuid, label text, type text, school_id uuid, status text, created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$ select * from app_private.inventory_spots(); $$;
revoke all on function public.inventory_spots() from public, anon;
grant execute on function public.inventory_spots() to authenticated;
