-- APPLIED 16 Dec 2026 to the Supabase project grn-dashboard (as two migrations: day_slim_flags_and_food, then day_slim_flags_and_food_hasmv_fix). Written 16 Dec 2026.
-- This file is the final version of the function (the fix is `_hasMv` wrapped in coalesce, so a day without movement gives false, not null). The backfill is a separate step.
--
-- Why: the Upload page and the Profit & loss page still read every FULL day (337 MB) although they only need a few small numbers from the long part of each day
-- (mv, items, grns), which day_slim leaves out. This puts those few numbers into day_slim, so both pages can read the short copy (about 19 MB) like the Sales pages.
--
--   _hasMv   true when the day has a stock movement object      (Upload: "Stock movement" Loaded / Missing; the page used !!d.mv)
--   _nItems  number of stock items in the day                   (Upload: the "Items" column; the page used d.items.length)
--   _nGrns   number of GRN documents in the day                 (Upload: the GRN column;      the page used d.grns.length)
--   _food    { ok, sales, ideal, actual, grn }                  (Profit & loss: the cost of food of the day)
--            ok/sales/ideal/actual are exactly what money() in src/lib/calc.ts works out (the day's own "sum" when it has one, else from items, mv and sales);
--            grn is exactly grnValue() in src/lib/pnl-real.ts (food items received against a GRN, valued at the movement's unit cost).
--
-- Only day_slim_data() changes. Nothing in datasets, day_summary or the triggers changes. The slim trigger already fires on every change of datasets.data, so a
-- saved day gets the new numbers in the same transaction; if the step ever fails the save still succeeds and sync_errors records it (as before).
-- The numbers are worked out in SQL with numeric, the app with JavaScript doubles: they can differ in the 12th decimal place, never by a sen.
--
-- AFTER RUNNING:
--   1. The rolled-back test (below), then the backfill month by month with rebuild_day_slim(from, to) (every slim row differs now, so every row is rewritten;
--      about 17,400 rows; one month at a time keeps each statement far under the 8 second limit of the app role).
--   2. Bump SCHEMA in src/lib/slim-cache.ts from 1 to 2 in the same release as the app that reads the new numbers. The backfill copies datasets.updated_at
--      into day_slim.updated_at, so the browser copy cannot tell that the short days changed shape; the bump throws old copies away.
--   3. Prove it: e2e Profit & loss and Upload read from the short days must give exactly the text they give from every full day.
--
-- To undo (the app ignores the extra keys if they are there, and falls back to the full days when they are not):
--   restore the previous day_slim_data() from 20261215061145_day_slim.sql and run rebuild_day_slim for every month again.

create or replace function public.day_slim_data(p_data jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  with src as (
    select coalesce(p_data, '{}'::jsonb) as d
  ),
  -- The food items of the day with their stock movement entry (null when the movement has none for that code).
  fi as (
    select i.value as item,
           case when jsonb_typeof(s.d -> 'mv') = 'object' then s.d -> 'mv' -> (i.value ->> 'code') end as m
    from src s,
         jsonb_array_elements(case when jsonb_typeof(s.d -> 'items') = 'array' then s.d -> 'items' else '[]'::jsonb end) i
    where i.value ->> 'cat' = 'FOOD'
  ),
  -- money(): per food item, the unit cost is |varrm / varq| when varq is not 0, else the movement's cost (0 without a movement entry).
  per as (
    select
      coalesce((m ->> 'outPos')::numeric, 0)
        * case when coalesce((item ->> 'varq')::numeric, 0) <> 0
               then abs(coalesce((item ->> 'varrm')::numeric, 0) / (item ->> 'varq')::numeric)
               else coalesce((m ->> 'cost')::numeric, 0) end as ideal_v,
      -coalesce((item ->> 'varrm')::numeric, 0) as extra
    from fi
  ),
  mon as (
    select coalesce(sum(ideal_v), 0) as ideal, coalesce(sum(ideal_v + extra), 0) as actual from per
  ),
  -- grnValue(): in-quantities of movement events whose reason carries a GRN number, times the movement's unit cost.
  grn as (
    select coalesce(sum(inq * cost), 0) as v
    from (
      select coalesce((m ->> 'cost')::numeric, 0) as cost,
             coalesce((
               select sum((e ->> 'in')::numeric)
               from jsonb_array_elements(case when jsonb_typeof(m -> 'events') = 'array' then m -> 'events' else '[]'::jsonb end) e
               where coalesce((e ->> 'in')::numeric, 0) > 0 and (e ->> 'r') ~ '\(GRN/\d+/\d+\)'
             ), 0) as inq
      from fi
      where m is not null
    ) q
  )
  select (s.d - 'mv' - 'items' - 'counts' - 'grns')
    || jsonb_build_object(
         '_tier', 'slim',
         '_hasMv', coalesce(jsonb_typeof(s.d -> 'mv') = 'object', false),
         '_nItems', case when jsonb_typeof(s.d -> 'items') = 'array' then jsonb_array_length(s.d -> 'items') else 0 end,
         '_nGrns', case when jsonb_typeof(s.d -> 'grns') = 'array' then jsonb_array_length(s.d -> 'grns') else 0 end,
         '_food', case
           -- the day's own "sum" wins, as in money()
           when jsonb_typeof(s.d -> 'sum') = 'object' then
             jsonb_build_object('ok', true,
               'sales', coalesce((s.d -> 'sum' ->> 'sales')::numeric, 0),
               'ideal', coalesce((s.d -> 'sum' ->> 'ideal')::numeric, 0),
               'actual', coalesce((s.d -> 'sum' ->> 'actual')::numeric, 0),
               'grn', (select v from grn))
           -- otherwise it needs items, movement and sales
           when jsonb_typeof(s.d -> 'items') = 'array' and jsonb_typeof(s.d -> 'mv') = 'object' and jsonb_typeof(s.d -> 'sales') = 'object' then
             jsonb_build_object('ok', true,
               'sales', coalesce((s.d -> 'sales' ->> 'net')::numeric, 0),
               'ideal', (select ideal from mon),
               'actual', (select actual from mon),
               'grn', (select v from grn))
           when jsonb_typeof(s.d -> 'items') = 'array' and jsonb_typeof(s.d -> 'mv') = 'object' then
             jsonb_build_object('ok', false, 'grn', (select v from grn))
           else jsonb_build_object('ok', false, 'grn', 0)
         end)
  from src s
$$;

revoke all on function public.day_slim_data(jsonb) from public, anon, authenticated;

-- Rolled-back test to run before the backfill (take any real day with a count and movement; the figures must equal money() and grnValue() in the app,
-- which the Count & GRN and Profit & loss pages show for that day):
--   begin;
--   select id, public.day_slim_data(data) -> '_food' as food, public.day_slim_data(data) -> '_hasMv' as has_mv,
--          public.day_slim_data(data) -> '_nItems' as n_items, public.day_slim_data(data) -> '_nGrns' as n_grns
--   from public.datasets where outlet_key <> '__sys' and date_iso = '2026-11-25' limit 5;
--   rollback;
-- A day with no items, no movement or no sales must give { "ok": false, "grn": 0 }; a day whose data is null must not raise.
