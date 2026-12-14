-- School portal: School Admins see deliveries, rental stock, their contract, sent invoices and marketing kit
-- for their own school only. Internal roles keep exactly the access they had.

-- 1. Season board: School Admins may call it. Rows were already limited to schools they can see.
create or replace function app_private.season_board(p_mode text)
returns table (school_id uuid, school_name text, orders bigint, done bigint, units numeric, units_done numeric,
  last_done date, due date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  year_start date := make_date(
    case when extract(month from current_date) >= 7 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end, 7, 1);
  pool text[];
  done_st text[];
  terms text[];
begin
  if not (app_private.has_cap('logs') or app_private.has_cap('inventory') or app_private.user_role() = 'school_admin') then
    raise exception 'Your role cannot open the season board.';
  end if;
  if p_mode = 'fall' then
    pool := array['delivered', 'completed', 'returned']; done_st := array['returned']; terms := array['Fall'];
  elsif p_mode = 'spring' then
    -- Blank terms count toward spring.
    pool := array['delivered', 'completed', 'returned']; done_st := array['returned']; terms := array['Spring', 'Academic year', ''];
  else
    pool := array['processing', 'on-hold', 'delivered', 'completed', 'returned']; done_st := array['delivered', 'completed', 'returned']; terms := null;
  end if;
  return query
  with u as (
    select l.order_id, sum(l.qty) as units
    from public.order_lines l
    join public.orders o on o.id = l.order_id
    where o.placed_on >= year_start
      and (terms is null or coalesce(l.term, '') = any (terms))
      and l.product_id is not null and l.product_id <> 'p-unit'
      and l.name !~* 'upgrade|extension|termination|transfer|fee|cleaning|assembl|disassembl|delivery|shipping|coverage|warranty|insurance'
    group by l.order_id
    having sum(l.qty) > 0
  )
  select o.school_id, case when o.school_id is null then coalesce(nullif(o.billing_school, ''), 'School not matched') end,
    count(*), count(*) filter (where o.status = any (done_st)),
    sum(u.units), coalesce(sum(u.units) filter (where o.status = any (done_st)), 0),
    max(o.status_changed_at::date) filter (where o.status = any (done_st)),
    max(case p_mode when 'delivery' then r.fall_move_in when 'spring' then r.spring_move_out end)
  from public.orders o
  join u on u.order_id = o.id
  left join public.school_registered_info r on r.school_id = o.school_id
  where o.placed_on >= year_start and o.status = any (pool)
    -- Campus Managers see only their own schools, like today.
    and (app_private.has_cap('directory') or app_private.can_see_school(o.school_id))
  group by o.school_id, case when o.school_id is null then coalesce(nullif(o.billing_school, ''), 'School not matched') end;
end;
$$;

-- 2. School stock: School Admins may call it, and get only their own schools' rows.
create or replace function app_private.school_stock()
returns table (school_id uuid, school_name text, category text, ordered numeric, in_stock numeric, has_stock boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (app_private.has_cap('inventory') or app_private.user_role() = 'school_admin') then
    raise exception 'Your role cannot open Inventory.';
  end if;
  return query
  with lines as (
    select o.school_id, case when o.school_id is null then nullif(o.billing_school, '') end as school_name, l.qty,
      -- Products no longer published fall back to their name, like the sheet's script.
      case when p.id is null then app_private.stock_categories_by_name(l.name)
        else app_private.stock_categories(p.sku, p.name, p.categories) end as cats,
      coalesce(l.addons, '{}') as addons
    from public.orders o
    join public.order_lines l on l.order_id = o.id
    left join public.woo_products p on p.id = l.woo_product_id and p.status = 'publish'
    where o.placed_on >= date '2026-01-01' and o.status in ('processing', 'completed')
      and l.woo_product_id is not null
  ), ordered as (
    select x.school_id, x.school_name, c as category, sum(x.qty) as qty
    from lines x, unnest(x.cats) c
    where x.school_id is not null or x.school_name is not null
    group by 1, 2, 3
    union all
    select x.school_id, x.school_name, a, sum(x.qty)
    from lines x, unnest(x.addons) a
    where x.school_id is not null or x.school_name is not null
    group by 1, 2, 3
  ), ordered_sum as (
    select o.school_id, o.school_name, o.category, sum(o.qty) as qty from ordered o group by 1, 2, 3
  ), live as (
    select s.school_id, c as category, sum(s.rental_qty) as qty
    from public.woo_school_stock s
    join public.woo_products p on p.id = s.product_id and p.status = 'publish'
    cross join lateral unnest(app_private.stock_categories(p.sku, p.name, p.categories)) c
    where s.school_id is not null
      and not (p.name like '%All-in-1 Package%' or 'Super Combo' = any (p.categories))
    group by 1, 2
  ), manual as (
    select a.school_id, 'Shelf' as category, a.shelf::numeric as qty from public.addon_stock a where a.shelf is not null
    union all
    select a.school_id, 'Ladder', a.ladder::numeric from public.addon_stock a where a.ladder is not null
  ), stock as (
    -- Hand counts replace the store's number for that school and product.
    select l.school_id, l.category, l.qty from live l
    where not exists (select 1 from manual m where m.school_id = l.school_id and m.category = l.category)
    union all
    select m.school_id, m.category, m.qty from manual m
  ), stocked as (
    select distinct s.school_id from stock s
  )
  select coalesce(o.school_id, s.school_id), o.school_name, coalesce(o.category, s.category),
    coalesce(o.qty, 0), s.qty, (k.school_id is not null)
  from ordered_sum o
  full join stock s on s.school_id = o.school_id and s.category = o.category
  left join stocked k on k.school_id = coalesce(o.school_id, s.school_id)
  where app_private.has_cap('inventory') or app_private.can_see_school(coalesce(o.school_id, s.school_id));
end;
$$;

-- 3. One school's contract, sent invoices and marketing kit, for School Admins (and Managers previewing).
-- Drafts, invoices not yet sent, and voided ones are left out.
create or replace function app_private.portal_school(p_school uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ok as (
    select 1 where app_private.user_role() in ('school_admin', 'manager') and app_private.can_see_school(p_school)
  ), s as (
    select sc.* from public.schools sc, ok where sc.id = p_school
  ), cur as (
    select c.* from public.contracts c where c.school_id = p_school
    order by c.end_date desc nulls last, c.start_date desc nulls last limit 1
  )
  select case when not exists (select 1 from s) then null else jsonb_build_object(
    'contract', (select jsonb_build_object(
        'start', cur.start_date, 'end', cur.end_date, 'type', cur.contract_type,
        'pdf', nullif((select d.pdf_url from public.contract_details d where d.contract_id = cur.id), ''),
        'docs', coalesce((select jsonb_agg(jsonb_build_object('title', cd.title, 'url', cd.url) order by cd.created_at)
                            from public.contract_documents cd where cd.contract_id = cur.id and coalesce(cd.url, '') <> ''), '[]'::jsonb))
      from cur),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object(
        'number', coalesce(nullif(i.qb_number, ''), i.ref), 'date', i.invoice_date, 'due', i.due_date, 'period', i.period,
        'po', i.po, 'total', i.total, 'status', i.status, 'paidAt', i.paid_at) order by i.invoice_date desc)
      from public.invoices i where i.school_id = p_school and i.status in ('In QuickBooks', 'Paid')), '[]'::jsonb),
    'kit', coalesce((select jsonb_agg(jsonb_build_object('title', a.title, 'url', a.url, 'updatedAt', a.updated_at) order by a.updated_at desc)
      from public.assets a, s
      where a.status = 'Active' and a.category = 'Marketing kit'
        and exists (select 1 from unnest(string_to_array(coalesce(a.tags, ''), ',')) tg
                     where regexp_replace(replace(lower(regexp_replace(tg, '^\s*school:', '', 'i')), '&', 'and'), '[^a-z0-9]', '', 'g') = s.name_key)), '[]'::jsonb)
  ) end
$$;
revoke all on function app_private.portal_school(uuid) from public, anon;
grant execute on function app_private.portal_school(uuid) to authenticated;

create or replace function public.portal_school(p_school uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.portal_school(p_school) $$;
revoke all on function public.portal_school(uuid) from public, anon;
grant execute on function public.portal_school(uuid) to authenticated;
