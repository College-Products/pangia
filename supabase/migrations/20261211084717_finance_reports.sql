-- Sales tax and year-end totals, calculated in the database from the synced orders, so the
-- browser never downloads every order (apiSalesTax_ and apiYearEnd_ in Code.gs).
-- These run as the person asking, so the orders rules decide: Finance and Managers only.

-- Web orders by tax period and state. A school's state and rate come from school_tax.
create or replace function public.finance_sales_by_period(p_kind text)
returns table (
  period text, state text, orders bigint, gross numeric, taxable numeric, exempt numeric, tax numeric,
  refunds numeric, refund_tax numeric, no_tax bigint, no_tax_gross numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  with o as (
    select
      case p_kind
        when 'year' then to_char(x.placed_on, 'YYYY')
        when 'month' then to_char(x.placed_on, 'YYYY-MM')
        else to_char(x.placed_on, 'YYYY') || '-Q' || extract(quarter from x.placed_on)::int
      end as period,
      coalesce(nullif(upper(trim(st.state)), ''), '??') as state,
      coalesce(st.tax_rate, 0) as rate,
      x.items_net + x.shipping + x.other_fees + x.processing_fee as gross,
      x.items_net, x.taxable_net, x.tax, x.refunded, x.refunded_tax
    from public.orders x
    left join public.school_tax st on st.school_id = x.school_id
  )
  select period, state, count(*), sum(gross), sum(taxable_net), sum(greatest(0, gross - taxable_net)), sum(tax),
    sum(refunded), sum(refunded_tax),
    -- Orders at a taxed school with no tax on file: mostly orders from the old website.
    count(*) filter (where tax = 0 and rate > 0 and items_net > 0),
    coalesce(sum(gross) filter (where tax = 0 and rate > 0 and items_net > 0), 0)
  from o
  group by period, state;
$$;

-- Web sales lines for one year, three ways: by line name (grouped into products in the app),
-- by school and by month. Plus the year's refunds.
create or replace function public.finance_year_lines(p_year int)
returns table (dim text, key text, school_id uuid, qty numeric, net numeric, tax numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with l as (
    select l.name, l.qty, l.net, l.tax, o.placed_on, o.school_id, coalesce(nullif(o.billing_school, ''), 'Unknown school') as billing
    from public.order_lines l
    join public.orders o on o.id = l.order_id
    where o.placed_on >= make_date(p_year, 1, 1) and o.placed_on < make_date(p_year + 1, 1, 1)
  )
  select 'product', name, null::uuid, sum(qty), sum(net), sum(tax) from l group by name
  union all
  select 'school', case when school_id is null then billing end, school_id, 0, sum(net), sum(tax) from l
    group by school_id, case when school_id is null then billing end
  union all
  select 'month', to_char(placed_on, 'YYYY-MM'), null, 0, sum(net), sum(tax) from l group by to_char(placed_on, 'YYYY-MM')
  union all
  select 'refunds', 'all', null, 0, coalesce(sum(refunded), 0), 0 from public.orders
    where placed_on >= make_date(p_year, 1, 1) and placed_on < make_date(p_year + 1, 1, 1);
$$;

-- When the order sync last caught up, and how many orders are on file. Finance and Managers.
create or replace function public.orders_sync_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.has_cap('finance') then
    raise exception 'Only Managers and Finance can see the sales sync.';
  end if;
  return jsonb_build_object(
    'syncedAt', (select value ->> 'doneAt' from app_private.sync_state where name = 'woo_orders'),
    'ordersOnFile', (select count(*) from public.orders)
  );
end;
$$;

-- The Sync now button: asks the sync to run now instead of waiting for the next 10-minute run.
create or replace function public.request_orders_sync()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app_private.has_cap('finance') then
    raise exception 'Only Managers and Finance can sync sales.';
  end if;
  perform app_private.call_sync_orders();
  return public.orders_sync_status();
end;
$$;

revoke all on function public.finance_sales_by_period(text), public.finance_year_lines(int),
  public.orders_sync_status(), public.request_orders_sync() from public, anon;
grant execute on function public.finance_sales_by_period(text), public.finance_year_lines(int),
  public.orders_sync_status(), public.request_orders_sync() to authenticated;
