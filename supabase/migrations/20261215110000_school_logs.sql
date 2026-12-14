-- CM, Delivery and Collection logs stay in Google Sheets. Apps Script sends each school's log links
-- and its open CM task count every 15 minutes, through the sync-logs function.
alter table public.schools
  add column cm_open_tasks integer check (cm_open_tasks >= 0),
  add column logs_synced_at timestamptz;

-- The sync-logs function signs in as service_role, which has no table access by default here.
grant select (cm_log_url, delivery_log_url, collection_log_url, cm_open_tasks, logs_synced_at) on public.schools to service_role;
grant update (cm_log_url, delivery_log_url, collection_log_url, cm_open_tasks, logs_synced_at) on public.schools to service_role;
