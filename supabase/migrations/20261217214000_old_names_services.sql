-- Older order lines (product no longer published) are grouped by name. Fees, transfers, relocations,
-- services and loft configurations are services: leave them out of rentals and stock, like current products.
create or replace function app_private.stock_categories_by_name(p_name text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case
    when btrim(coalesce(p_name, '')) ~* '(\mfee$|^transfer$|^relocation$|^service:|^upgrade:|^z class|loft\s*config|\(purchase\))' then '{}'::text[]
    when p_name ~* 'loft' then array['Loft Kit']
    when p_name ~* 'microchill|combination appliance' then array['MicroChill Combo']
    when p_name ~* 'safe' then array['Safe']
    when p_name ~* 'fridge' then array['Fridge/Freezer']
    when p_name ~* 'microwave' then array['Microwave']
    else array['Other'] end;
$$;
