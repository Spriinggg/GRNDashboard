-- APPLIED 15 Dec 2026 as two migrations (datasets_no_shrink_guard, version 20261215062240, then datasets_no_shrink_guard_fix, version 20261215062359). This file is the final version with the fix included, so it can be run once.
-- NOT YET RUN. Review it, then it is applied once to the Supabase project grn-dashboard.
--
-- Step 4 of the database pipeline plan (see DB_PIPELINE_ANALYSIS.md, risk R1, layer 3; question Q3).
-- Danger: once the app holds slim days (no mv, no items), an upload for one of them would save the day back without its stock movement and stock count,
-- and the full copy in datasets would be overwritten. The app is made to refuse that (layers 1 and 2); this is the last line of defence, in the database,
-- for any save that gets past the app: an older copy of the app still open in a browser, a bug, or a hand-written query.
--
-- Rule: an UPDATE of a day is refused when the stored day has a non-empty mv (stock movement) or a non-empty items (stock count) and the new data
-- has none. Replacing them with different, non-empty values is allowed, so a normal re-upload of a movement or stock count file still works
-- (the app replaces mv with the new report's mv, parse.ts). A new day (INSERT) is not affected. Saving other things (sales, channels, platforms) is not affected.
--
-- When refused, the whole statement stops with error 23514 and a message that names the day, so the app can show it. Nothing is written.
-- Because it is one statement, a batch upload that contains one refused day is refused as a whole, which is the safe side.
--
-- It runs before the other triggers (the name sorts first), so a refused save does no other work.
--
-- On purpose (a rare, deliberate correction by the project owner in SQL, never from the app), the rule can be switched off for one transaction:
--   begin;  set local app.allow_shrink = 'on';  update ... ;  commit;
-- The API cannot set this value.
--
-- Nothing is read or changed in existing rows. The function is not SECURITY DEFINER and EXECUTE is revoked from everyone.
--
-- To undo:
--   drop trigger if exists datasets_guard_no_shrink on public.datasets;
--   drop function if exists public.datasets_guard_no_shrink();

create or replace function public.datasets_guard_no_shrink()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  -- stock movement: an object with at least one entry. stock count: an array with at least one entry. (coalesce: a missing key is "none", not NULL)
  old_mv boolean := coalesce(jsonb_typeof(old.data -> 'mv') = 'object' and old.data -> 'mv' <> '{}'::jsonb, false);
  new_mv boolean := coalesce(jsonb_typeof(new.data -> 'mv') = 'object' and new.data -> 'mv' <> '{}'::jsonb, false);
  old_it boolean := coalesce(jsonb_typeof(old.data -> 'items') = 'array' and old.data -> 'items' <> '[]'::jsonb, false);
  new_it boolean := coalesce(jsonb_typeof(new.data -> 'items') = 'array' and new.data -> 'items' <> '[]'::jsonb, false);
  lost text := '';
begin
  if coalesce(current_setting('app.allow_shrink', true), '') = 'on' then
    return new;
  end if;

  if old_mv and not new_mv then lost := 'mv (stock movement)'; end if;
  if old_it and not new_it then
    lost := case when lost = '' then 'items (stock count)' else lost || ' and items (stock count)' end;
  end if;

  if lost <> '' then
    raise exception 'Refused: this save would remove % from %. Open the day in full and save again.', lost, old.id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke all on function public.datasets_guard_no_shrink() from public, anon, authenticated;

drop trigger if exists datasets_guard_no_shrink on public.datasets;
create trigger datasets_guard_no_shrink
  before update on public.datasets
  for each row
  when (old.data is distinct from new.data)
  execute function public.datasets_guard_no_shrink();

-- After running, check it exists (expect datasets_guard_no_shrink with tgenabled = 'O'):
--   select tgname, tgenabled from pg_trigger where tgrelid = 'public.datasets'::regclass and not tgisinternal order by 1;
-- Then one rolled-back test: dropping mv is refused; dropping items is refused; replacing mv with another non-empty one passes; changing sales passes;
-- a new day passes; an upsert carrying a slim day over a full day is refused; the switch app.allow_shrink = 'on' lets a deliberate change through.
