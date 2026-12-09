-- Run on the grn-dashboard project on 9 December 2026.
--
-- grn_check: one small row for every item of every GRN, already matched to the Stock Movement of the same day by GRN number.
-- The full day stays in `datasets`. Without this table the GRN cross-check has to read the full days (each one carries the whole stock movement),
-- which is the slow read that day_summary was made to avoid. With it, the page reads only the rows it shows.
--
-- The app fills it: every upload writes the rows of the days it saves, and a delete removes them. The GRN cross-check card has a one-time
-- "Build GRN checks" button (admin) that fills it for the days saved so far. Until the table is there the card keeps working the old way.
--
-- status: exact | unit | qty | miss | nomv | only  (see src/lib/grn-check.ts)
--   exact  same quantity, same unit            unit  recorded under the GRN number in another unit
--   qty    same unit, different quantity       miss  the day has a movement, but no IN record carries this GRN and item
--   nomv   the day has no Stock Movement yet, so it has not been matched (not an error)
--   only   the movement received the item under a GRN number that has no uploaded GRN (the GRN may not have been uploaded).
--          There is no GRN quantity for these rows (qty is 0), and they are not counted as GRN items or as a delivery.
--
-- Additive only: nothing in `datasets` is changed.
-- To undo: drop view public.grn_check_daily; drop view public.grn_day_ids; drop table public.grn_check;

create table if not exists public.grn_check (
  id text primary key,                         -- "<day id>|<GRN number>|<position on the GRN>"
  day_id text not null,                        -- the same id as datasets.id, "OUTLETKEY|dd/mm/yyyy"
  outlet_key text not null,
  outlet text not null,
  date text not null,                          -- dd/mm/yyyy, as the app shows it
  date_iso date not null,
  grn_no text not null,
  code text not null,
  descr text not null default '',
  qty numeric not null default 0,
  uom text not null default '',
  status text not null check (status in ('exact', 'unit', 'qty', 'miss', 'nomv', 'only')),
  in_qty numeric,                              -- what the Stock Movement recorded under this GRN number, when it did
  in_uom text,
  updated_at timestamptz not null default now()
);

create index if not exists grn_check_date_idx on public.grn_check (date_iso, outlet_key);
create index if not exists grn_check_outlet_date_idx on public.grn_check (outlet_key, date_iso);
create index if not exists grn_check_day_idx on public.grn_check (day_id);
create index if not exists grn_check_status_idx on public.grn_check (status);

alter table public.grn_check enable row level security;

-- Any signed-in user can read, add, update and delete these rows, because they are derived from `datasets` and replaced on every upload.
-- Anonymous users get nothing.
drop policy if exists grn_check_select on public.grn_check;
drop policy if exists grn_check_insert on public.grn_check;
drop policy if exists grn_check_update on public.grn_check;
drop policy if exists grn_check_delete on public.grn_check;
create policy grn_check_select on public.grn_check for select to authenticated using (true);
create policy grn_check_insert on public.grn_check for insert to authenticated with check (true);
create policy grn_check_update on public.grn_check for update to authenticated using (true) with check (true);
create policy grn_check_delete on public.grn_check for delete to authenticated using (true);

grant select, insert, update, delete on public.grn_check to authenticated;
-- Supabase gives anon some default privileges on new tables. Nobody who is not signed in should have any on these.
revoke all on public.grn_check from anon;

-- Re-uploading a day replaces its rows, so the upload deletes them first. That is part of saving, which any signed-in user may do,
-- so delete is open here. Deleting a whole day from the app is still admin-only, because it is gated on `datasets`.

-- One row for each outlet and day, counted. The charts read this (a few thousand rows at most) and never the item rows.
create or replace view public.grn_check_daily with (security_invoker = true) as
select
  outlet_key,
  max(outlet) as outlet,
  date_iso,
  (count(distinct grn_no) filter (where status <> 'only'))::int as grns,   -- uploaded GRNs only
  (count(*) filter (where status <> 'only'))::int as items,                -- items on uploaded GRNs only
  (count(*) filter (where status = 'exact'))::int as n_exact,
  (count(*) filter (where status = 'unit'))::int as n_unit,
  (count(*) filter (where status = 'qty'))::int as n_qty,
  (count(*) filter (where status = 'miss'))::int as n_miss,
  (count(*) filter (where status = 'nomv'))::int as n_nomv,
  (count(*) filter (where status = 'only'))::int as n_only
from public.grn_check
group by outlet_key, date_iso;

grant select on public.grn_check_daily to authenticated;
revoke all on public.grn_check_daily from anon;

-- The ids of the saved days that carry a GRN, or whose stock movement shows a GRN receipt (day_summary.has_grn). The "Build GRN checks"
-- button reads only these days, not all of them.
create or replace view public.grn_day_ids with (security_invoker = true) as
select id
from public.datasets
where jsonb_typeof(data -> 'grns') = 'array' and jsonb_array_length(data -> 'grns') > 0
union
select id
from public.day_summary
where has_grn;

grant select on public.grn_day_ids to authenticated;
revoke all on public.grn_day_ids from anon;

-- After running, check they exist and the table is empty (the app fills it):
--   select count(*) from public.grn_check;                                     -- 0 at first
--   select count(*) from public.grn_day_ids;                                   -- the days that have a GRN (2,067 on 9 Dec 2026)
-- After the "Build GRN checks" button has run:
--   select count(*) from public.grn_check;                                     -- one row per GRN item
--   select count(*), sum(items) from public.grn_check_daily;
