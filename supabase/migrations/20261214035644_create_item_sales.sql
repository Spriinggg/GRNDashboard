-- Run on the grn-dashboard project on 14 December 2026 (after the owner's go-ahead). Gate 1 of ITEM_SALES_PLAN.md.
-- (The functions were first created without `set search_path`; the Supabase advisor flagged that, so 20261214040036_item_sales_function_search_path.sql
-- added it. The two staging tables were first logged and without an autovacuum setting: 20261214055637_item_sales_staging_lean.sql changed that. This file
-- already has both changes, so a fresh run needs only this file and the seed.)
--
-- Item sales on real data. Everything here is new: nothing in `datasets`, `day_summary`, `grn_check` or `shopee_invoices` is changed.
-- To undo (in this order):
--   drop function if exists public.item_partners, public.item_sales_page, public.commit_item_pairs, public.stage_item_pairs,
--     public.rebuild_item_month, public.save_item_day, public.jsonb_add_items;
--   drop table if exists public.item_pairs_stage, public.item_bills_stage, public.item_pairs, public.item_bills, public.item_pair_total,
--     public.item_sales_month, public.item_sales_day, public.item_files, public.item_catalog;
--
-- Flow:  receipt file -> parser (in the browser, src/lib/parse-item-sales.ts) -> save_item_day (one call for each outlet and day)
--        -> rebuild_item_month (one call for each month) -> item_sales_page (what /sales/items reads, about 640 rows).
--        Pairs: stage_item_pairs (chunks) -> commit_item_pairs (once for each file) -> item_partners (what the basket card reads).
--
-- Items are kept under the CATALOG name (item_catalog.name, the menu name), not under the receipt SKU: the receipts carry one dish under
-- many SKUs and spellings, and src/lib/item-canonical.ts joins them before anything is saved (ITEM_SALES_PLAN_TECHNICAL.md section 8).
--
-- Security: the same pattern as day_summary and grn_check. Any signed-in user can read, add and update; delete is admin only on the tables
-- that hold uploaded data (item_sales_day, item_files, item_catalog) and open on the tables that are rebuilt from them. Anonymous gets nothing.
-- The functions run as the caller (security invoker), so the policies apply to them too. Each one has its own statement time limit.

-- ---------------------------------------------------------------------------------------------------------------------------------
-- item_catalog: the menu names. Seeded by 20261214035740_seed_item_catalog.sql from the old item-sales.json (639 items).
create table if not exists public.item_catalog (
  name text primary key,                       -- the menu name the pages show
  sku text,                                    -- the SKU of the old item-sales.json (a receipt SKU is not unique to a dish)
  category text not null default 'Unmapped',   -- Pizza, Sides, Drinks, ...; 'Unmapped' until an admin sets it
  size text not null default '',               -- Personal, Regular, Large or ''
  sub text,                                    -- the bigger group when the page groups it (Drinks under Sides)
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------------------------------------------
-- item_files: one uploaded receipt file. It stops the same file being added twice, records which outlet-days it covers (first and last bill
-- number, to catch an overlapping export and a bill cut between two files) and makes an upload retryable: a file is `saved` only when its
-- last write is done.
create table if not exists public.item_files (
  hash text primary key,                       -- SHA-256 of the file, hex
  name text not null,
  platform text not null default 'pos',
  filters text not null default '',            -- the "Filters:" line of the report (a file with different filters is refused)
  layout text not null default '',             -- grouped or flat
  lines integer not null default 0,            -- item lines in the file
  bills integer not null default 0,
  date_from date,
  date_to date,
  days jsonb not null default '[]'::jsonb,     -- [{"key":"RAWANG","date":"2026-02-24","first":"052/001","last":"052/090","bills":90}, ...]
  status text not null default 'pending' check (status in ('pending', 'saved', 'blocked')),
  note text not null default '',               -- why a file was blocked
  pairs_done boolean not null default false,   -- its bill pairs are in item_pairs
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  saved_at timestamptz
);
create index if not exists item_files_status_idx on public.item_files (status);

-- ---------------------------------------------------------------------------------------------------------------------------------
-- item_sales_day: the source of truth. One row for each outlet, day and platform; the items are a compact object
-- {"catalog name": [quantity, net sales RM]}. About 15,000 rows for a year.
create table if not exists public.item_sales_day (
  outlet_key text not null,                    -- the same key as datasets and day_summary
  outlet text not null,
  date_iso date not null,
  platform text not null default 'pos' check (platform in ('pos', 'app', 'grab', 'shopee', 'panda')),
  items jsonb not null default '{}'::jsonb,
  bills integer not null default 0,
  lines integer not null default 0,
  files text[] not null default '{}',          -- hashes of the files that were added to this row
  updated_at timestamptz not null default now(),
  primary key (outlet_key, date_iso, platform)
);
create index if not exists item_sales_day_date_idx on public.item_sales_day (date_iso);

-- ---------------------------------------------------------------------------------------------------------------------------------
-- item_sales_month: what the page reads. Rebuilt from item_sales_day by rebuild_item_month, so it can never be counted twice.
create table if not exists public.item_sales_month (
  month date not null,                         -- first day of the month
  outlet_key text not null,
  platform text not null default 'pos',
  item text not null,                          -- item_catalog.name
  qty numeric not null default 0,
  net numeric not null default 0,              -- RM, after discount, before SST and service charge
  primary key (month, outlet_key, platform, item)
);
create index if not exists item_sales_month_platform_idx on public.item_sales_month (platform, month);

-- ---------------------------------------------------------------------------------------------------------------------------------
-- "What customers buy with it": counts of bills, for the whole period and the whole chain. Additive and guarded by item_files.pairs_done.
-- A bill carries an item when any line of it is on the bill (RM 0 lines too), as the old basket file did (ITEM_SALES_PLAN_TECHNICAL.md 8.2).
create table if not exists public.item_pair_total (
  id smallint primary key default 1 check (id = 1),
  bills bigint not null default 0              -- bills with at least one counted item
);
create table if not exists public.item_bills (
  item text primary key,
  bills bigint not null default 0              -- bills that carry the item
);
create table if not exists public.item_pairs (
  item_a text not null,
  item_b text not null,
  bills integer not null default 0,            -- bills that carry both
  primary key (item_a, item_b),
  check (item_a < item_b)
);
create index if not exists item_pairs_b_idx on public.item_pairs (item_b);

-- Pairs of one file wait here until the file is complete, so a stopped upload adds nothing. A chunk can be sent again: it replaces itself.
-- UNLOGGED and with its own autovacuum setting (20261214055637_item_sales_staging_lean.sql): these tables fill and empty again for every file, and
-- without it their indexes grew to 16 MB for one month of files.
-- No primary key or index on purpose (20261214060615_item_sales_staging_no_index.sql): the rows live for a few seconds and are inserted and deleted for
-- every file, so the index pages of a key grew to 25 MB for 54 files and were never given back. stage_item_pairs deletes a chunk before it inserts it
-- again, so there are no duplicates.
create unlogged table if not exists public.item_bills_stage (
  file text not null,
  chunk integer not null,
  item text not null,
  bills integer not null
);
create unlogged table if not exists public.item_pairs_stage (
  file text not null,
  chunk integer not null,
  item_a text not null,
  item_b text not null,
  bills integer not null,
  check (item_a < item_b)
);
alter table public.item_pairs_stage set (autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_threshold = 200);
alter table public.item_bills_stage set (autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_threshold = 200);

-- ---------------------------------------------------------------------------------------------------------------------------------
-- Row level security and grants.
alter table public.item_catalog enable row level security;
alter table public.item_files enable row level security;
alter table public.item_sales_day enable row level security;
alter table public.item_sales_month enable row level security;
alter table public.item_pair_total enable row level security;
alter table public.item_bills enable row level security;
alter table public.item_pairs enable row level security;
alter table public.item_bills_stage enable row level security;
alter table public.item_pairs_stage enable row level security;

do $$
declare
  t text;
  admin_delete text[] := array['item_catalog', 'item_files', 'item_sales_day', 'item_pairs', 'item_bills', 'item_pair_total'];
  catalog_admin_update text[] := array['item_catalog'];
begin
  foreach t in array array['item_catalog', 'item_files', 'item_sales_day', 'item_sales_month', 'item_pair_total', 'item_bills', 'item_pairs', 'item_bills_stage', 'item_pairs_stage'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (true)', t || '_insert', t);
    -- The catalog is edited by admins only (renaming or recategorising changes every page); the other tables are written by any upload.
    if t = any (catalog_admin_update) then
      execute format('create policy %I on public.%I for update to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_update', t);
    else
      execute format('create policy %I on public.%I for update to authenticated using (true) with check (true)', t || '_update', t);
    end if;
    if t = any (admin_delete) then
      execute format('create policy %I on public.%I for delete to authenticated using (public.is_admin())', t || '_delete', t);
    else
      execute format('create policy %I on public.%I for delete to authenticated using (true)', t || '_delete', t);
    end if;
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    -- Supabase gives anon some default privileges on new tables. Nobody who is not signed in should have any on these.
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------------------
-- Functions. All of them run as the caller (security invoker).

-- Adds two item objects {"name": [qty, net]} key by key.
create or replace function public.jsonb_add_items(a jsonb, b jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_array(q, round(n, 2))), '{}'::jsonb)
  from (
    select k, sum(q) as q, sum(n) as n
    from (
      select e.key as k, (e.value ->> 0)::numeric as q, (e.value ->> 1)::numeric as n from jsonb_each(coalesce(a, '{}'::jsonb)) e
      union all
      select e.key as k, (e.value ->> 0)::numeric as q, (e.value ->> 1)::numeric as n from jsonb_each(coalesce(b, '{}'::jsonb)) e
    ) u
    group by k
  ) s;
$$;

-- Adds the items of one file to one outlet-day. Returns false and changes nothing when this file is already in that day (the same file again).
-- One statement, so two people uploading at once cannot lose an addition. `p_continued` is true when the first bill of this file is the last
-- bill of an earlier file for the same outlet-day (a bill cut between two files): that bill is then counted once.
create or replace function public.save_item_day(
  p_file text, p_outlet_key text, p_outlet text, p_date date, p_platform text,
  p_items jsonb, p_bills integer, p_lines integer, p_continued boolean default false
)
returns boolean
language plpgsql
set statement_timeout = '20s'
set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.item_sales_day as d (outlet_key, outlet, date_iso, platform, items, bills, lines, files)
  values (p_outlet_key, p_outlet, p_date, p_platform, coalesce(p_items, '{}'::jsonb), p_bills, p_lines, array[p_file])
  on conflict (outlet_key, date_iso, platform) do update set
    items = public.jsonb_add_items(d.items, excluded.items),
    bills = d.bills + excluded.bills - case when p_continued then 1 else 0 end,
    lines = d.lines + excluded.lines,
    files = d.files || p_file,
    updated_at = now()
  where not (p_file = any (d.files));
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Rebuilds the monthly rows of one month from the daily rows. Delete and insert are one transaction, so a month is never half built.
create or replace function public.rebuild_item_month(p_month date)
returns integer
language plpgsql
set statement_timeout = '60s'
set search_path = ''
as $$
declare
  m date := date_trunc('month', p_month)::date;
  n integer;
begin
  delete from public.item_sales_month where month = m;
  insert into public.item_sales_month (month, outlet_key, platform, item, qty, net)
  select m, d.outlet_key, d.platform, e.key, sum((e.value ->> 0)::numeric), round(sum((e.value ->> 1)::numeric), 2)
  from public.item_sales_day d
  cross join lateral jsonb_each(d.items) e
  where d.date_iso >= m and d.date_iso < (m + interval '1 month')::date
  group by d.outlet_key, d.platform, e.key;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- What /sales/items reads: one object with the months, the number of outlets and one entry for each item (about 640), in the shape of the old
-- item-sales.json: {name, sku, category, size, sub, u: units by month, n: net by month, o: outlets that sold it by month}.
-- `p_platforms` null means all platforms added together.
create or replace function public.item_sales_page(p_platforms text[] default null)
returns jsonb
language sql
stable
set statement_timeout = '20s'
set search_path = ''
as $$
  with s as (
    select * from public.item_sales_month where p_platforms is null or platform = any (p_platforms)
  ),
  months as (select distinct month from s),
  cell as (
    select item, month, sum(qty) as u, sum(net) as n, count(distinct outlet_key) filter (where qty > 0) as o
    from s group by item, month
  ),
  per_item as (
    select it.item,
           array_agg(coalesce(c.u, 0) order by m.month) as u,
           array_agg(coalesce(c.n, 0) order by m.month) as n,
           array_agg(coalesce(c.o, 0) order by m.month) as o
    from (select distinct item from s) it
    cross join months m
    left join cell c on c.item = it.item and c.month = m.month
    group by it.item
  )
  select jsonb_build_object(
    'months', coalesce((select jsonb_agg(to_char(month, 'YYYY-MM') order by month) from months), '[]'::jsonb),
    'outlets', (select count(distinct outlet_key) from s),
    'items', coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'name', p.item, 'sku', coalesce(c.sku, ''), 'category', coalesce(c.category, 'Unmapped'), 'size', coalesce(c.size, ''),
        'sub', c.sub, 'u', to_jsonb(p.u), 'n', to_jsonb(p.n), 'o', to_jsonb(p.o)
      )) order by p.item), '[]'::jsonb)
  )
  from per_item p
  left join public.item_catalog c on c.name = p.item;
$$;

-- Pairs, step 1: one chunk of one file (send chunks under 1 MB). p_items is {"item": bills}, p_pairs is [["a","b",bills], ...] with a < b.
-- Sending a chunk again replaces it.
create or replace function public.stage_item_pairs(p_file text, p_chunk integer, p_items jsonb, p_pairs jsonb)
returns void
language plpgsql
set statement_timeout = '20s'
set search_path = ''
as $$
begin
  delete from public.item_bills_stage where file = p_file and chunk = p_chunk;
  delete from public.item_pairs_stage where file = p_file and chunk = p_chunk;
  insert into public.item_bills_stage (file, chunk, item, bills)
  select p_file, p_chunk, e.key, e.value::integer from jsonb_each_text(coalesce(p_items, '{}'::jsonb)) e;
  insert into public.item_pairs_stage (file, chunk, item_a, item_b, bills)
  select p_file, p_chunk, least(t ->> 0, t ->> 1), greatest(t ->> 0, t ->> 1), sum((t ->> 2)::integer)
  from jsonb_array_elements(coalesce(p_pairs, '[]'::jsonb)) t
  where t ->> 0 <> t ->> 1
  group by least(t ->> 0, t ->> 1), greatest(t ->> 0, t ->> 1);
end;
$$;

-- Pairs, step 2: when every chunk of the file is staged, add them all in one transaction and mark the file. Returns false (and adds nothing)
-- when the file is unknown or its pairs were already added. `p_bills` is the number of bills of the file with at least one counted item.
create or replace function public.commit_item_pairs(p_file text, p_bills integer)
returns boolean
language plpgsql
set statement_timeout = '60s'
set search_path = ''
as $$
begin
  update public.item_files set pairs_done = true where hash = p_file and not pairs_done;
  if not found then
    return false;
  end if;
  insert into public.item_pair_total (id, bills) values (1, p_bills)
  on conflict (id) do update set bills = public.item_pair_total.bills + excluded.bills;
  insert into public.item_bills (item, bills)
  select item, sum(bills) from public.item_bills_stage where file = p_file group by item
  on conflict (item) do update set bills = public.item_bills.bills + excluded.bills;
  insert into public.item_pairs (item_a, item_b, bills)
  select item_a, item_b, sum(bills) from public.item_pairs_stage where file = p_file group by item_a, item_b
  on conflict (item_a, item_b) do update set bills = public.item_pairs.bills + excluded.bills;
  delete from public.item_bills_stage where file = p_file;
  delete from public.item_pairs_stage where file = p_file;
  return true;
end;
$$;

-- The partners of one item: bills with both, the share of the item's bills that carry the partner, and the lift
-- [bills(A and B) / bills(A)] / [bills(B) / bills(all)]. The old basket file kept items with at least 200 bills, partners with at least 30 bills
-- together and the 10 strongest (ITEM_SALES_PLAN_TECHNICAL.md 8.2); those are the defaults.
create or replace function public.item_partners(
  p_item text, p_limit integer default 10, p_min_item_bills integer default 200, p_min_together integer default 30
)
returns table (partner text, together integer, share numeric, lift numeric)
language sql
stable
set statement_timeout = '10s'
set search_path = ''
as $$
  with a as (select bills from public.item_bills where item = p_item and bills >= p_min_item_bills),
       t as (select bills from public.item_pair_total where id = 1),
       p as (
         select case when item_a = p_item then item_b else item_a end as partner, bills
         from public.item_pairs
         where (item_a = p_item or item_b = p_item) and bills >= p_min_together
       )
  select p.partner, p.bills,
         round(p.bills::numeric / a.bills, 4),
         round((p.bills::numeric / a.bills) / (b.bills::numeric / t.bills), 3)
  from p
  cross join a
  cross join t
  join public.item_bills b on b.item = p.partner and b.bills >= p_min_item_bills
  order by p.bills desc, p.partner
  limit p_limit;
$$;

grant execute on function public.jsonb_add_items(jsonb, jsonb) to authenticated;
grant execute on function public.save_item_day(text, text, text, date, text, jsonb, integer, integer, boolean) to authenticated;
grant execute on function public.rebuild_item_month(date) to authenticated;
grant execute on function public.item_sales_page(text[]) to authenticated;
grant execute on function public.stage_item_pairs(text, integer, jsonb, jsonb) to authenticated;
grant execute on function public.commit_item_pairs(text, integer) to authenticated;
grant execute on function public.item_partners(text, integer, integer, integer) to authenticated;
revoke execute on function public.jsonb_add_items(jsonb, jsonb), public.save_item_day(text, text, text, date, text, jsonb, integer, integer, boolean),
  public.rebuild_item_month(date), public.item_sales_page(text[]), public.stage_item_pairs(text, integer, jsonb, jsonb),
  public.commit_item_pairs(text, integer), public.item_partners(text, integer, integer, integer) from anon, public;

-- After running, check the tables exist and are empty, the catalog is seeded (next file), and anonymous gets nothing:
--   select count(*) from public.item_sales_day;                                -- 0
--   select count(*) from public.item_catalog;                                  -- 639 after the seed
--   select public.item_sales_page();                                           -- {"items": [], "months": [], "outlets": 0}
-- As anonymous (the Supabase API with the anon key), every select on these tables must return nothing or "permission denied".
