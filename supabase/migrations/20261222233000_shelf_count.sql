-- Orders with both a shelf and a ladder only counted the ladder. Count both.
update public.order_lines set addons = array['Shelf', 'Ladder']
 where addons = array['Ladder'] and upgrades ~* 'shelf' and upgrades ~* 'ladder';
