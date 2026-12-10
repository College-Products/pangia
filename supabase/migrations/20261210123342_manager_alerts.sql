-- Manager email alerts for registered info changes (notifyManagers_ in Code.gs).
-- Every 5 minutes, the scheduler calls the notify-managers server function. It emails Managers
-- once per school and person for changes not sent yet, then marks them as sent.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

alter table public.change_history add column notified_at timestamptz;

-- Nothing that happened before alerts existed should be emailed.
update public.change_history set notified_at = now() where kind = 'reg';

create index change_history_unnotified on public.change_history (at)
  where kind = 'reg' and notified_at is null;

-- The call to the server function. The shared secret lives in Vault (set once from the command line,
-- never in this repo), and the function checks it, so nobody else can trigger the emails.
create or replace function app_private.call_notify_managers()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'notify_managers_secret';
  if secret is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://qqjsaqcgaxmwivswkxdp.supabase.co/functions/v1/notify-managers',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-pangia-secret', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end;
$$;
revoke all on function app_private.call_notify_managers() from public, anon, authenticated;

select cron.schedule('notify-managers', '*/5 * * * *', 'select app_private.call_notify_managers()');
