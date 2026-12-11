# Item sales on real data: plan, stages and risks

Status: plan only, written 11 December 2026. Nothing in this file is built or run yet. The database is not touched until Gate 1 is approved.

Current state of the app: `/sales/items` ships empty with a "Not implemented yet" notice (`ITEM_SALES_READY = false` in `src/lib/item-sales.ts`). The old `item-sales.json` and `item-baskets.json` (the Gate 0 reference for parity) were moved out of the repository to `GRN tracker/item-sales-reference/` because `public/` is served to everyone and they hold real sales figures. Do not put them back in `public/`.

## 1. Goal

Replace the static `item-sales.json` and `item-baskets.json` (now in `item-sales-reference/`) with data that comes from files uploaded in the app.

```
Upload data  ->  parser (in the browser)  ->  Supabase tables  ->  /sales/items page
  (receipt files)     (Zeoniq Sales Details Report)                 (reads the monthly table)
```

Also in scope:

- A new column in the "Data for each day" table on Upload data, short name **Item sales**, showing the platform logos that have item data for that outlet and day. The existing column "Items" (stock items counted) stays as it is.
- The "What customers buy with it" engine, built from the same files.
- Room for the other channels (App, Grab, Shopee, foodpanda) later, in the same tables, with a `platform` column.

## 2. The source file (what was checked)

Zeoniq "Sales Details Report", receipt level. 604 files in `Zeoniq/Receipt` of the Drive download, plus the loose files in Downloads.

- Six header rows, then repeating blocks: `Business Date`, `Outlet`, `Bill No.`, item lines (SKU-Name, gross, discount, net, tax, charge, gross with all, net with charges, quantity, inventory cost, std. cost, points), a `Subtotal` for each bill, and a `Grand Total` row at the end.
- Every file stops at exactly 10,000 item lines (about 6 million lines and 1.1 million bills in all). A file holds 1 to 2 business days; one outlet-day can be split over two files.
- The last bill of each file checked is complete, so a bill is not cut between files (5 files checked, to be confirmed on all in Gate 0).
- The `Filters` line shows the whole month, not the days in the file. The date must come from the `Business Date:` lines.
- About 30% of the lines are RM 0 (combo parts, free items). Some files have negative lines (16 to 194 per file) and some lines have a price with quantity 0 (for example "Combo Deal").
- A bill has 4.1 different items on average.
- The file has no category; it has only SKU and name. Categories come from `item-sales.json` (639 items, no name with two SKUs, no SKU with two names).

## 3. Design

All new tables are additive (nothing in `datasets` or other tables changes), written as migration files in `supabase/migrations/` for review first, like `day_summary`.

| Table | One row is | Size (estimate) | Purpose |
|---|---|---|---|
| `item_sales_day` | outlet + day + platform; items in compact jsonb `{sku: [qty, net]}`; list of file hashes | about 15k rows | Source of truth. Delete and replace work. Feeds the Upload column. |
| `item_sales_month` | month + outlet + platform + SKU | about 75k rows | What the page reads. Rebuilt from `item_sales_day` by one SQL function, so it can never be counted twice. |
| `item_pairs` | pair of SKUs (a < b), whole period, chain wide; plus bills for each item | about 100k to 250k rows | "What customers buy with it". Additive, guarded by the file ledger. |
| `item_files` | one uploaded file: hash, filter text, covered outlet-days with first and last bill number, status | about 700 rows | Stops double counting, detects overlap, makes upload retryable. |
| `item_catalog` | SKU: name, category, size, family | about 700 rows | Category and display name. Seeded from `item-sales.json`. |

Why these sizes: storing every outlet + day + item is about 2 million rows, too big for the Free plan (500 MB, 8 s statement limit; the database is 248 MB now). Pairs by month would be about 1 million rows, so pairs are kept for the whole period. A 45 file sample (7%) already gave 77,639 distinct SKU pairs.

### The "what customers buy with it" engine

Counting, not machine learning. For item A and item B:

- `bills(A)`, `bills(A and B)`, `bills(all)` from the tables above.
- Share of A's bills that carry B = `bills(A and B) / bills(A)`.
- Lift = `[bills(A and B) / bills(A)] / [bills(B) / bills(all)]` (how many times more likely than chance).

There is no customer id in the data and about 330 menu items, so a recommender model would add nothing. Sets of three or more items, if ever wanted, use Apriori or FP-growth, which are also counting.

## 4. Stages and gates

Each stage has a pass condition. Do not start the next stage before the gate passes.

### Gate 0: parser and dry run (no database)

Work:

- `src/lib/parse-item-sales.ts`: detect "Sales Details Report", read Business Date, Outlet (by outlet code), Bill No. and item lines; return per outlet-day items, bills, and pair counts.
- Reuse `outlet-aliases.ts` and the 46 HQ outlet scope (Rawang to Anggun City; other names skipped and listed).
- A Node script that runs the parser over all 604 files and writes a result file.
- Unit tests (`node:test`) on small synthetic workbooks, like the other parser tests.

Pass when:

1. For every file, the sum of the parsed lines equals the file's Grand Total (net, quantity).
2. Monthly totals for each item equal `item-sales.json` (parity). Every difference is explained and turned into a rule in code (the script that built the JSON is not in the repo, so its exclusion rules must be rebuilt this way).
3. Top partners of the items in `item-baskets.json` match.
4. The effect of counting only paid lines (net above 0) on the pairs is measured and reported.
5. No bill is cut between two files (all 604 files).

### Gate 1: migration reviewed and applied

Work: migration files for the five tables, row level security like `day_summary` (read and add for signed-in users, delete for admins only, nothing for anonymous), the SQL functions (`save_item_day`, `rebuild_item_month`, `add_item_pairs`, with their own statement time limit), `item_catalog` seed.

Pass when: the migration is reviewed by the owner, applied once, Supabase advisors show nothing new, a request as anonymous gets nothing, and the tables are empty.

### Gate 2: one month through the Upload page

Work: the "POS items" card on Upload data goes live (the other four stay "not built"), the Upload report shows lines read, outlet-days saved, skipped outlets, unknown SKUs and blocked files. The new **Item sales** column appears in "Data for each day". The page reads from the database only behind a switch (admin only).

Pass when: November is loaded, its totals equal the JSON, the same file uploaded twice changes nothing, an overlapping file is blocked, and each outlet-day net from receipts is compared with the POS sales of that day (a day that is short is flagged in the table).

### Gate 3: backfill

Work: the other months, a month at a time, 50 to 60 files each. Watch the database size and the timeouts.

Pass when: every month ties to the JSON, the database stays under 330 MB, and the live pages show no new timeouts.

### Gate 4: switch the page

Work: `/sales/items` reads `item_sales_month` through one function that returns about 640 rows (same shape as the JSON). The Channel filter reads the `platform` column. The JSON stays as a fallback for a few weeks.

Pass when: the page shows the same figures as before, loads as fast, and the switch can go back to the JSON at any time.

### Gate 5: more channels (later)

Each platform parser fills the same tables with its own `platform`. Before that: confirm whether delivery orders keyed at the till are already in the POS receipts (Sales Mode), and build the platform item to SKU map (platform names have no SKU).

## 5. Risks and counters

| # | Risk | Counter | Checked in |
|---|---|---|---|
| 1 | Counted twice (same file again, or an overlapping export) | File hash ledger; overlap check on bill number ranges for each outlet-day; save and ledger in one transaction | Gate 2 |
| 2 | Incomplete data that looks right | Lines must equal the file's Grand Total; receipts compared with POS sales for each outlet-day, short days flagged | Gate 0, 2 |
| 3 | Rules of the old script are lost | Parity test with the JSON; every difference becomes a written rule | Gate 0 |
| 4 | Fake pairs from combo parts (a pizza inside a combo always appears with the combo) | Pairs from paid lines only; measure the effect first | Gate 0 |
| 5 | Delivery orders also in the POS receipts | "All channels" shows a warning until confirmed; ask for the Sales Mode column in the export, or compare one day | Gate 5 |
| 6 | Free plan limits (500 MB, 8 s, 60 connections) | Small tables only; page reads a function that returns about 640 rows; rebuild function has its own time limit; stop at 330 MB; throttled uploads | Gate 1, 3 |
| 7 | Too many pairs | Whole period, chain wide only; keep the pair table small by pruning pairs below 3 bills after the backfill | Gate 3 |
| 8 | Upload stops halfway | Every outlet-day save is atomic and repeatable; file counts as done only when its ledger row is written last; Rebuild button and an "out of date" banner | Gate 2 |
| 9 | Same dish under many SKUs ("Garlic Twist" has 14) | Key on SKU; `family` column in `item_catalog` so signals are not split | Gate 1 |
| 10 | Outlet mapped wrongly | Use the outlet code (001, 052) and the existing alias layer; skipped outlets listed | Gate 0 |
| 11 | Odd lines (RM 0, negative, price with quantity 0) | Keep all so totals tie to the Grand Total; negative lines are left out of baskets | Gate 0 |
| 12 | Noisy lift when counts are small | Minimum 200 bills for the item and 30 together before a pair is ranked | Gate 2 |
| 13 | Two people upload at once | Upsert on the primary key; additions commute | Gate 2 |
| 14 | Security (row level security, functions) | Same policy pattern as `day_summary`; functions run as the caller; test as anonymous; run advisors | Gate 1 |
| 15 | Two sources of item sales (ProductSales and receipts) | Only receipts are accepted for item sales | Gate 0 |
| 16 | Export filter differs (voided or non-sale lines included) | Keep the Filters line; reject files that differ | Gate 0 |
| 17 | Deleting a day does not remove its pairs | Item sales delete is admin only with a warning; "Rebuild that month" from the original files | Gate 2 |
| 18 | Dates read the wrong way (d/m against m/d) | Parse as date only (no time zone); check day and month ranges and that the date is inside the file's declared range | Gate 0 |
| 19 | Browser slow or out of memory on 600 files | Files one at a time with progress; send in chunks under 1 MB; skip files already in the ledger | Gate 3 |

## 6. Rollback

- Every table and function is new, so rollback is `drop` of those objects.
- The page keeps the `item-sales.json` fallback behind a switch until Gate 4 has run for a few weeks.
- Nothing in `datasets`, `day_summary`, `grn_check` or `shopee_invoices` is changed at any stage.

## 7. Open questions

1. Category of SKUs not in `item-sales.json`: show "Unmapped" in the Upload report and let an admin set it, or default to Sides?
2. Pairs on paid lines only (recommended) or all lines as the current basket file does?
3. Can the Zeoniq export include the Sales Mode column? It decides risk 5.
4. Should the existing column "Items" on Upload data be renamed (for example "Counted") now that "Item sales" is next to it?
