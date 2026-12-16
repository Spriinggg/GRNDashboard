-- Table-level privileges for app_settings.
--
-- RLS policies alone are not enough: Postgres also requires table GRANTs, and
-- 20261208022435_create_app_settings.sql created the table without them. So every
-- read and write from the browser (anon / authenticated roles) was denied with
-- "permission denied for table app_settings" — the maintenance toggle looked
-- dead because the write 403'd and the read silently fell back to {on:false}.
--
-- RLS still gates writes to admins (app_settings_write USING is_admin()); these
-- grants only let the roles reach the table so the policies can be evaluated.
grant select on public.app_settings to anon, authenticated;
grant insert, update on public.app_settings to authenticated;
