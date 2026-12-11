-- Moves the two sync functions' privileged work into app_private (not reachable through the API),
-- and leaves thin public wrappers that run as the caller. Same behavior: Finance and Managers only.

create or replace function app_private.orders_sync_status()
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

create or replace function app_private.request_orders_sync()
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
  return app_private.orders_sync_status();
end;
$$;

revoke all on function app_private.orders_sync_status(), app_private.request_orders_sync() from public, anon;
grant execute on function app_private.orders_sync_status(), app_private.request_orders_sync() to authenticated;

create or replace function public.orders_sync_status()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select app_private.orders_sync_status(); $$;

create or replace function public.request_orders_sync()
returns jsonb
language sql
security invoker
set search_path = ''
as $$ select app_private.request_orders_sync(); $$;
