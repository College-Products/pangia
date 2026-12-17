-- Standalone Loft Configurations stay counted as ordered. Bundles are handled further down.
create or replace function app_private.stock_categories(p_sku text, p_name text, p_cats text[])
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  sku text := coalesce(p_sku, '');
  nm text := coalesce(p_name, '');
  out text[] := '{}';
begin
  if nm ~* 'loft\s*config' and nm not like '%All-in-1 Package%' then return array['Loft Configuration']; end if;
  if sku like 'CP-LOFT-SHELF%' then return array['Shelf']; end if;
  if sku like 'CP-LOFT-LADDER%' then return array['Ladder']; end if;
  if 'Default Post Purchase Service' = any (coalesce(p_cats, '{}'))
     or nm like 'Service:%' or nm like 'Upgrade:%' or nm ~* '\mfee\s*$' or sku = 'CP-ETF' or nm like 'Z Class%' or nm like '%(Purchase)%' then
    return '{}';
  end if;
  if nm like '%All-in-1 Package%' or 'Super Combo' = any (coalesce(p_cats, '{}')) then
    if nm ~* 'loft config' then out := array_append(out, 'Loft Configuration'::text); elsif nm ~* 'loft' then out := array_append(out, 'Loft Kit'::text); end if;
    if nm ~* 'microchill|combination appliance' then out := array_append(out, 'MicroChill Combo'::text); end if;
    if nm ~* 'safe' then out := array_append(out, 'Safe'::text); end if;
    if nm ~* 'fridge' then out := array_append(out, 'Fridge/Freezer'::text); end if;
    if nm ~* 'microwave' then out := array_append(out, 'Microwave'::text); end if;
    return case when cardinality(out) > 0 then out else array['Bundle (unclassified)'] end;
  end if;
  if sku like 'CP-LOFT-KIT%' or sku like 'CP-JR-LOFT%' or sku like 'CP-LOFT%' then return array['Loft Kit']; end if;
  if sku like 'CP-MCC%' then return array['MicroChill Combo']; end if;
  if sku like 'CP-MCFO%' then return array['Fridge/Freezer']; end if;
  if sku like 'CP-SAFE%' then return array['Safe']; end if;
  if nm ~* 'microwave' then return array['Microwave']; end if;
  return array['Other'];
end;
$$;
