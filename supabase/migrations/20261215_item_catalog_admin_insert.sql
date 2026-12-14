-- The menu names (item_catalog) are changed by an admin only: insert joins update and delete.
-- Before this, any signed-in user could add a name. Nothing in the app inserts into item_catalog (the names are seeded by a migration),
-- so the upload and the pages keep working. Reading stays open to signed-in users.
drop policy if exists item_catalog_insert on public.item_catalog;
create policy item_catalog_insert on public.item_catalog for insert to authenticated with check (public.is_admin());
