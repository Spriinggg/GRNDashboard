-- APPLIED 15 Dec 2026 (version 20261215053513). The null-safe fix to day_summary_values() that followed it is 20261215053552_day_summary_values_null_safe.sql; apply both, in this order.
-- NOT YET RUN. Review it, then it is applied once to the Supabase project grn-dashboard.
--
-- Step 2 of the database pipeline plan (see DB_PIPELINE_ANALYSIS.md, risks R3, R4, R8).
-- day_summary is written today only by the browser, as a second step after the day is saved. When that second step is skipped (an older copy of the app,
-- a failed request) the row goes stale: on 15 Dec 2026, 26 rows differed from their day (20 has_grn, 4 counted, 2 variance).
-- This moves the work into the database, in the same transaction as the save, so a row can no longer be missed.
--
-- This file creates objects only. It does NOT fill the table: the fill (backfill) is run afterwards, month by month, so no single statement runs long.
-- Nothing in `datasets` is changed. The app keeps working as before: it still writes day_summary itself, and the values are the same, so the two writes agree.
--
-- The rule is the SQL version of daySummaryRow / dayChecks / totVar (src/lib/checks.ts, src/lib/calc.ts):
--   counted   = nCounts is not 0                     n_counts = nCounts (0 when absent)
--   has_grn   = any stock movement line has a reason that contains "GRN" (any case)
--   has_ded   = any stock movement item has outPos > 0, or the day has POS sales (a sales object)
--   variance  = sum of items[].varrm (0 when there are no items)         sample = the sample flag
-- It was checked against 15,804 stored rows: the only differences are the 26 stale rows above, and all 4,000 days with GRN lines in the other months agree.
--
-- Rows written: every day with a date, for every outlet (including the 17 closed, non-HQ outlets that the app ignores). The app already keeps only the
-- 46 HQ outlets when it reads the table, so these extra rows (1,481) are harmless and the rule needs no outlet list.
--
-- If the summary step ever fails, the save still succeeds and the problem is recorded in sync_errors (never lost, never blocking an upload).
--
-- To undo (nothing else depends on it; day_summary keeps its rows and the app goes on writing it itself):
--   drop trigger if exists datasets_sync_day_summary_ins on public.datasets;
--   drop trigger if exists datasets_sync_day_summary_upd on public.datasets;
--   drop trigger if exists datasets_sync_day_summary_del on public.datasets;
--   drop function if exists public.datasets_sync_day_summary();
--   drop function if exists public.rebuild_day_summary(date, date);
--   drop function if exists public.day_summary_values(jsonb);
--   drop table if exists public.sync_errors;

-- 1. Where problems are recorded. Row level security is on and there is no policy, so nobody can read or write it through the API.
create table if not exists public.sync_errors (
  id bigint generated always as identity primary key,
  happened_at timestamptz not null default now(),
  source text not null,
  row_id text,
  op text,
  message text
);
alter table public.sync_errors enable row level security;
revoke all on public.sync_errors from anon, authenticated;

-- 2. The rule. It reads the JSON defensively (checks the type before using a value) and changes nothing.
create or replace function public.day_summary_values(p_data jsonb)
returns table (counted boolean, n_counts integer, has_grn boolean, has_ded boolean, variance numeric, sample boolean)
language sql
stable
set search_path = public
as $$
  with mv as (
    select m.value as item
    from jsonb_each(case when jsonb_typeof(p_data -> 'mv') = 'object' then p_data -> 'mv' else '{}'::jsonb end) m
  )
  select
    coalesce((p_data ->> 'nCounts')::numeric, 0) <> 0,
    coalesce((p_data ->> 'nCounts')::numeric, 0)::integer,
    exists (
      select 1
      from mv, jsonb_array_elements(case when jsonb_typeof(mv.item -> 'events') = 'array' then mv.item -> 'events' else '[]'::jsonb end) e
      where e ->> 'r' ~* 'GRN'
    ),
    exists (select 1 from mv where (mv.item ->> 'outPos')::numeric > 0) or jsonb_typeof(p_data -> 'sales') = 'object',
    coalesce((
      select sum((i ->> 'varrm')::numeric)
      from jsonb_array_elements(case when jsonb_typeof(p_data -> 'items') = 'array' then p_data -> 'items' else '[]'::jsonb end) i
    ), 0),
    coalesce((p_data ->> 'sample')::boolean, false)
$$;

-- 3. The trigger function. SECURITY DEFINER so it can write day_summary and sync_errors whatever the caller may do (the app's write policies on
--    day_summary can then be removed later). The search_path is fixed. EXECUTE is revoked from everyone below, so it cannot be called from the API.
create or replace function public.datasets_sync_day_summary()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := case when tg_op = 'DELETE' then old.id else new.id end;
begin
  if tg_op = 'DELETE' then
    delete from public.day_summary where id = old.id;
    return old;
  end if;

  if new.outlet_key = '__sys' or new.date_iso is null then
    delete from public.day_summary where id = new.id;   -- the checklist row and days without a date have no summary row
    return new;
  end if;

  insert into public.day_summary as s (id, outlet, outlet_key, date, date_iso, counted, n_counts, has_grn, has_ded, variance, sample)
  select new.id, coalesce(new.outlet, ''), new.outlet_key, coalesce(new.date, ''), new.date_iso, v.counted, v.n_counts, v.has_grn, v.has_ded, v.variance, v.sample
  from public.day_summary_values(new.data) v
  on conflict (id) do update set
    outlet = excluded.outlet, outlet_key = excluded.outlet_key, date = excluded.date, date_iso = excluded.date_iso,
    counted = excluded.counted, n_counts = excluded.n_counts, has_grn = excluded.has_grn, has_ded = excluded.has_ded,
    variance = excluded.variance, sample = excluded.sample, updated_at = now();
  return new;
exception when others then
  -- never block the save: record it and go on. A later save of the same day, or the backfill, fixes the row.
  insert into public.sync_errors (source, row_id, op, message) values ('day_summary', v_id, tg_op, sqlerrm);
  return coalesce(new, old);
end;
$$;

revoke all on function public.day_summary_values(jsonb) from public, anon, authenticated;
revoke all on function public.datasets_sync_day_summary() from public, anon, authenticated;

-- 4. The triggers. Insert and delete always fire. Update fires only when something the summary uses really changed, so saving identical data again costs nothing.
drop trigger if exists datasets_sync_day_summary_ins on public.datasets;
create trigger datasets_sync_day_summary_ins
  after insert on public.datasets
  for each row execute function public.datasets_sync_day_summary();

drop trigger if exists datasets_sync_day_summary_upd on public.datasets;
create trigger datasets_sync_day_summary_upd
  after update on public.datasets
  for each row
  when (old.data is distinct from new.data or old.outlet is distinct from new.outlet or old.outlet_key is distinct from new.outlet_key
        or old.date is distinct from new.date or old.date_iso is distinct from new.date_iso)
  execute function public.datasets_sync_day_summary();

drop trigger if exists datasets_sync_day_summary_del on public.datasets;
create trigger datasets_sync_day_summary_del
  after delete on public.datasets
  for each row execute function public.datasets_sync_day_summary();

-- 5. The backfill, one range of dates at a time (about 1.8 ms a day: a month is about 3 seconds, far inside the limit). It only writes rows that
--    really differ, and returns how many it wrote. Run it once per month after this file, then run the parity query. It is not callable from the API.
create or replace function public.rebuild_day_summary(p_from date, p_to date)
returns integer
language plpgsql
set search_path = public
as $$
declare
  n integer;
begin
  insert into public.day_summary as s (id, outlet, outlet_key, date, date_iso, counted, n_counts, has_grn, has_ded, variance, sample)
  select d.id, coalesce(d.outlet, ''), d.outlet_key, coalesce(d.date, ''), d.date_iso, v.counted, v.n_counts, v.has_grn, v.has_ded, v.variance, v.sample
  from public.datasets d
  cross join lateral public.day_summary_values(d.data) v
  where d.outlet_key <> '__sys' and d.date_iso between p_from and p_to
  on conflict (id) do update set
    outlet = excluded.outlet, outlet_key = excluded.outlet_key, date = excluded.date, date_iso = excluded.date_iso,
    counted = excluded.counted, n_counts = excluded.n_counts, has_grn = excluded.has_grn, has_ded = excluded.has_ded,
    variance = excluded.variance, sample = excluded.sample, updated_at = now()
  where (s.outlet, s.outlet_key, s.date, s.date_iso, s.counted, s.n_counts, s.has_grn, s.has_ded, s.variance, s.sample)
        is distinct from (excluded.outlet, excluded.outlet_key, excluded.date, excluded.date_iso, excluded.counted, excluded.n_counts, excluded.has_grn, excluded.has_ded, excluded.variance, excluded.sample);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.rebuild_day_summary(date, date) from public, anon, authenticated;

-- After running this file (before the backfill), check the objects (expect 3 triggers named datasets_sync_day_summary_*, all enabled):
--   select tgname, tgenabled from pg_trigger where tgrelid = 'public.datasets'::regclass and not tgisinternal order by 1;
-- Then the checks and the backfill are run one by one and reported (see DB_PIPELINE_ANALYSIS.md, section 7).
