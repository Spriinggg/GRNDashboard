-- NOT YET RUN. Review it, then it is applied once to the Supabase project grn-dashboard.
--
-- Step 3 of the database pipeline plan (see DB_PIPELINE_ANALYSIS.md, Q2: a physical table, not a view).
-- The pages that draw sales (Sales, By channel, By outlet) need only the short part of each day: sales, channels, platforms, outlet, date, flags.
-- The long part (mv 224 MB, items 88 MB, grns 6 MB) is 95% of the 337 MB. day_slim keeps a copy of each day WITHOUT that long part
-- (about 18 MB for all 17,404 days), so those pages can read 18 MB instead of 337 MB.
--
-- day_slim has the same columns as datasets (id, outlet, outlet_key, date, data, updated_at, date_iso), so the app only changes the table name it reads.
-- data = the day's data without mv, items, counts and grns, plus the marker "_tier":"slim", so the app can always tell a slim day from a full one.
-- The marker also means a slim day can never be mistaken for a full day and saved back.
--
-- It is kept in step by three triggers on datasets, in the same transaction as the save (same method as day_summary). If the slim step ever fails,
-- the save still succeeds and the problem is recorded in sync_errors. Nothing in datasets or day_summary is changed.
-- On update the slim row is rewritten only when its content really differs, so a stock-only change (mv, items) writes nothing here.
--
-- Access: only reading. The app (role authenticated) can read; nobody can write through the API. Only the triggers (SECURITY DEFINER) and the
-- backfill (run by the project owner) write. EXECUTE on the functions is revoked from everyone.
--
-- Space: about 18 MB of data plus indexes, roughly 25 MB in all, on a database of about 330 MB (Free plan limit 500 MB).
--
-- This file creates objects only. It does NOT fill the table: the fill (backfill) is run afterwards, month by month.
--
-- To undo (nothing else depends on it until the app is switched over):
--   drop trigger if exists datasets_sync_day_slim_ins on public.datasets;
--   drop trigger if exists datasets_sync_day_slim_upd on public.datasets;
--   drop trigger if exists datasets_sync_day_slim_del on public.datasets;
--   drop function if exists public.datasets_sync_day_slim();
--   drop function if exists public.rebuild_day_slim(date, date);
--   drop function if exists public.day_slim_data(jsonb);
--   drop table if exists public.day_slim;

-- 1. The table.
create table if not exists public.day_slim (
  id text primary key,
  outlet text,
  outlet_key text,
  date text,
  data jsonb,
  updated_at timestamptz,
  date_iso date
);
create index if not exists day_slim_date_idx on public.day_slim (date_iso);
create index if not exists day_slim_outlet_date_idx on public.day_slim (outlet_key, date_iso);

alter table public.day_slim enable row level security;
drop policy if exists day_slim_select on public.day_slim;
create policy day_slim_select on public.day_slim for select to authenticated using (true);
revoke all on public.day_slim from anon, authenticated;
grant select on public.day_slim to authenticated;

-- 2. The rule: what a slim day is made of. One place, used by the trigger and the backfill.
create or replace function public.day_slim_data(p_data jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select (coalesce(p_data, '{}'::jsonb) - 'mv' - 'items' - 'counts' - 'grns') || '{"_tier":"slim"}'::jsonb
$$;

-- 3. The trigger function. SECURITY DEFINER so it can write the table whatever the caller may do. Never blocks the save.
create or replace function public.datasets_sync_day_slim()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id text := case when tg_op = 'DELETE' then old.id else new.id end;
begin
  if tg_op = 'DELETE' then
    delete from public.day_slim where id = old.id;
    return old;
  end if;

  if new.outlet_key = '__sys' or new.date_iso is null then
    delete from public.day_slim where id = new.id;   -- the checklist row and days without a date have no slim row
    return new;
  end if;

  insert into public.day_slim as s (id, outlet, outlet_key, date, data, updated_at, date_iso)
  values (new.id, new.outlet, new.outlet_key, new.date, public.day_slim_data(new.data), coalesce(new.updated_at, now()), new.date_iso)
  on conflict (id) do update set
    outlet = excluded.outlet, outlet_key = excluded.outlet_key, date = excluded.date,
    data = excluded.data, updated_at = excluded.updated_at, date_iso = excluded.date_iso
  where (s.outlet, s.outlet_key, s.date, s.data, s.date_iso)
        is distinct from (excluded.outlet, excluded.outlet_key, excluded.date, excluded.data, excluded.date_iso);
  return new;
exception when others then
  insert into public.sync_errors (source, row_id, op, message) values ('day_slim', v_id, tg_op, sqlerrm);
  return coalesce(new, old);
end;
$$;

revoke all on function public.day_slim_data(jsonb) from public, anon, authenticated;
revoke all on function public.datasets_sync_day_slim() from public, anon, authenticated;

-- 4. The triggers: insert and delete always; update only when something the slim row uses really changed.
drop trigger if exists datasets_sync_day_slim_ins on public.datasets;
create trigger datasets_sync_day_slim_ins
  after insert on public.datasets
  for each row execute function public.datasets_sync_day_slim();

drop trigger if exists datasets_sync_day_slim_upd on public.datasets;
create trigger datasets_sync_day_slim_upd
  after update on public.datasets
  for each row
  when (old.data is distinct from new.data or old.outlet is distinct from new.outlet or old.outlet_key is distinct from new.outlet_key
        or old.date is distinct from new.date or old.date_iso is distinct from new.date_iso)
  execute function public.datasets_sync_day_slim();

drop trigger if exists datasets_sync_day_slim_del on public.datasets;
create trigger datasets_sync_day_slim_del
  after delete on public.datasets
  for each row execute function public.datasets_sync_day_slim();

-- 5. The backfill, one range of dates at a time. It writes only rows that are missing or differ, and returns how many it wrote.
create or replace function public.rebuild_day_slim(p_from date, p_to date)
returns integer
language plpgsql
set search_path = public
as $$
declare
  n integer;
begin
  insert into public.day_slim as s (id, outlet, outlet_key, date, data, updated_at, date_iso)
  select d.id, d.outlet, d.outlet_key, d.date, public.day_slim_data(d.data), coalesce(d.updated_at, now()), d.date_iso
  from public.datasets d
  where d.outlet_key <> '__sys' and d.date_iso between p_from and p_to
  on conflict (id) do update set
    outlet = excluded.outlet, outlet_key = excluded.outlet_key, date = excluded.date,
    data = excluded.data, updated_at = excluded.updated_at, date_iso = excluded.date_iso
  where (s.outlet, s.outlet_key, s.date, s.data, s.date_iso)
        is distinct from (excluded.outlet, excluded.outlet_key, excluded.date, excluded.data, excluded.date_iso);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.rebuild_day_slim(date, date) from public, anon, authenticated;

-- After running this file (before the backfill), check (expect 3 new triggers datasets_sync_day_slim_*, all enabled, and day_slim empty):
--   select tgname, tgenabled from pg_trigger where tgrelid = 'public.datasets'::regclass and not tgisinternal order by 1;
-- Then: a rolled-back test (insert, change only mv, change sales, delete), the backfill month by month, and the parity query:
--   every dataset day with a date has one slim row; slim data = datasets.data minus mv, items, counts, grns; no extra rows; sync_errors empty.
