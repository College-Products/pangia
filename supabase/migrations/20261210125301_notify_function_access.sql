-- The notify-managers server function signs in as service_role. This project does not grant
-- table access automatically, so give it only what it needs: read active Managers' emails,
-- and read and mark registered-info changes as emailed.
grant select (email, role, status) on public.profiles to service_role;
grant select (id, at, school_id, school_name, kind, field_label, actor_id, actor_name, source, notified_at) on public.change_history to service_role;
grant update (notified_at) on public.change_history to service_role;