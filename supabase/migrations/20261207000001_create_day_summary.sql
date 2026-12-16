-- NOT YET RUN. Review it, then run it once in the Supabase SQL editor (project grn-dashboard).
--
-- day_summary: one small row for every outlet and day, with only what the Count & GRN page needs
-- (was stock counted, was a GRN posted, were POS deductions found, and the food variance of the day).
-- The full day stays in `datasets`; this table is a short copy so that page can read 15,000 days in seconds instead of
-- reading every full day (which took over a minute and hit the 8 second statement limit on the Free plan).
--
-- The app fills it: every upload writes the summary rows of the days it saves, a delete removes them, and the Count & GRN page has a
-- one-time "Build summary" button that fills it for the days saved so far. Until the table is complete the page keeps working the old way.
--
-- Additive only: nothing in `datasets` is changed.
-- To undo: drop table public.day_summary;  (the app then goes back to reading the full days)

create table if not exists public.day_summary (
  id text primary key,                         -- the same id as datasets.id, "OUTLETKEY|dd/mm/yyyy"
  outlet_key text not null,
  outlet text not null,
  date text not null,                          -- dd/mm/yyyy, as the app shows it
  date_iso date not null,
  counted boolean not null default false,      -- stock counted that day
  n_counts integer not null default 0,         -- how many stock counts
  has_grn boolean not null default false,      -- a GRN shows in the stock movement
  has_ded boolean not null default false,      -- POS deductions show in the stock movement, or the day has POS sales
  variance numeric not null default 0,         -- food variance of the day in RM, 0 when there was no count
  sample boolean not null default false,       -- sample data, not real
  updated_at timestamptz not null default now()
);

create index if not exists day_summary_date_idx on public.day_summary (date_iso);
create index if not exists day_summary_outlet_date_idx on public.day_summary (outlet_key, date_iso);

alter table public.day_summary enable row level security;

-- Same rules as `datasets`: any signed-in user can read, add and update; only admins can delete. Anonymous users get nothing.
drop policy if exists day_summary_select on public.day_summary;
drop policy if exists day_summary_insert on public.day_summary;
drop policy if exists day_summary_update on public.day_summary;
drop policy if exists day_summary_delete on public.day_summary;
create policy day_summary_select on public.day_summary for select to authenticated using (true);
create policy day_summary_insert on public.day_summary for insert to authenticated with check (true);
create policy day_summary_update on public.day_summary for update to authenticated using (true) with check (true);
create policy day_summary_delete on public.day_summary for delete to authenticated using (public.is_admin());

grant select, insert, update, delete on public.day_summary to authenticated;

-- After running, check it exists and is empty (the app fills it):
--   select count(*) from public.day_summary;                                   -- 0 at first
-- After the "Build summary" button has run, the two counts should match (46 HQ outlets only, so datasets may be a little higher):
--   select count(*) from public.day_summary;
--   select count(*) from public.datasets where date_iso is not null;
