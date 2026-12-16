-- NOT YET RUN. Review it, then it is applied once to the Supabase project grn-dashboard.
--
-- Step 1 of the database pipeline plan (see DB_PIPELINE_ANALYSIS.md, risk R7).
-- datasets.updated_at has a default of now(), but nothing refreshes it when a day is saved again: the app upserts the day without that column,
-- so the old value stays. Measured on 15 Dec 2026: about 2,700 August and September days were re-saved, yet only 557 new rows carry that date.
-- Because of that, updated_at cannot tell that a day changed, which a browser cache and the summary check both need.
--
-- This adds one BEFORE UPDATE trigger that sets updated_at = now() when a row really changes.
--   * No data is read, changed or moved. No existing row is touched, so the old updated_at values stay as they are.
--   * It fires only when the row differs (old.* is distinct from new.*), so saving identical data again does not count as a change.
--   * The function is not SECURITY DEFINER and runs with the caller's rights. It has a fixed search_path.
--   * EXECUTE is revoked from everyone. A trigger function does not need the caller to hold EXECUTE when the trigger fires.
--
-- Do NOT backfill (no "update datasets set updated_at = now()"): that would rewrite every large row (337 MB) and grow the database on the Free plan.
--
-- To undo (nothing else depends on it):
--   drop trigger if exists datasets_touch_updated_at on public.datasets;
--   drop function if exists public.datasets_touch_updated_at();

create or replace function public.datasets_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.datasets_touch_updated_at() from public, anon, authenticated;

drop trigger if exists datasets_touch_updated_at on public.datasets;
create trigger datasets_touch_updated_at
  before update on public.datasets
  for each row
  when (old.* is distinct from new.*)
  execute function public.datasets_touch_updated_at();

-- After running, check it exists (expect one row, tgenabled = 'O'):
--   select tgname, tgenabled from pg_trigger where tgrelid = 'public.datasets'::regclass and not tgisinternal;
-- Then check it works on ONE day, inside a transaction that is rolled back so nothing is kept:
--   begin;
--   update public.datasets set data = data where id = (select id from public.datasets order by id limit 1);   -- identical data: updated_at must NOT change
--   update public.datasets set data = data || '{"_probe":1}' where id = (select id from public.datasets order by id limit 1);   -- changed data: updated_at must become now()
--   select id, updated_at from public.datasets order by id limit 1;
--   rollback;
