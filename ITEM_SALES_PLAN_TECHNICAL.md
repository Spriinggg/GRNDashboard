# Item sales on real data: technical plan (full detail)

The short version for readers who do not need the detail is ITEM_SALES_PLAN.md.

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

## 8. Gate 0 result (14 December 2026)

Parser: `src/lib/parse-item-sales.ts` (14 tests). Dry run: `scripts/item-sales-dry-run.mts` over all 604 files (556 in the main folder and 48 in the nested "Receipt " folder of the zip, same names, different files). Results are kept outside the repository.

Checks:

1. Tie to Grand Total: 604 of 604 files tie (net and quantity). No bill disagrees with its Subtotal, no orphan line, no unclosed bill.
2. Two layouts, both read: grouped (Business Date and Outlet rows) and flat (the 55 January files, date, outlet and item on every line).
3. Correction to section 2: a bill is cut between two files (421 bills, both parts have their own Subtotal). Item totals are not affected. A bill counts once; the ledger must treat "last bill of one file = first bill of the next file for the same outlet-day" as a continuation, not an overlap, and merge the SKU sets of its two parts before pairs are counted.
4. Parity with `item-sales.json`. The old script's rules, found by comparing monthly totals:
   - Leaves out the "Takeaway Packaging" items (all spellings): net is 2.7 percent of the total.
   - Leaves out the RM 0 crust option lines ("Original Hand-Tossed (P/R/L)" and spellings), which matters for units only.
   - Leaves out the Manhattan Fish Market outlets (026M, 063M, from June). The 46 HQ scope already does this.
   - Joins the many spellings and SKUs of one dish into one menu name ("US Favourite (Beef) Pizza (Large - 13")", "(Large )", "Pizza (Large)" are one item). 394 of the 639 items equal one receipt name exactly; the rest need this join, which becomes the mapping in `item_catalog`.
   - With the first three rules: net is within 0.04 to 0.25 percent of the JSON every month (about RM 900 to 4,600 a month, not yet explained), units within 0.4 to 0.9 percent (measured before the Manhattan outlets were removed from July on; not yet re-run).
5. Pairs: paid-only lines keep far fewer combo pairs (128,991 pairs against 198,444). The old basket file matches neither version closely (top 5 partners: 1.15 of 5 for all lines, 1.75 of 5 for paid lines), so its rule is still unknown.

Still open: the name join (mapping table), the packaging and crust patterns as written rules, the residual 0.1 percent of net, and the basket rule.

### 8.1 Item name mapping (14 December 2026)

`src/lib/item-canonical.ts` (8 tests) joins the spellings of one dish into one catalog name: excluded lines first (packaging, take away box, crust options), then an exact name, then a written alias (3 pairs), then a key rule (size, the word pizza, brackets and notes taken out; `KJ` items stay separate; when two catalog names share a key, the plain one wins). A name that none of these joins is `none` and is listed, never guessed.

Checked on all 604 files against the 639 items of `item-sales.json`: 579 receipt names are exact, 606 join by rule, 3 by alias, 18 are excluded, 18 are not menu items (RM 55 thousand net in all: drinking tumbler, Add ons, Delivery Fee and similar). 600 of the 639 items agree with the old file on net and units within 0.5 percent.

Known differences (not fixed, the old file looks inconsistent there): the Fish and Chip items (Dory, Pollock, Salmon), Mushroom Soup (8 percent), four drinks (1 to 3 percent) and about 30 items under RM 1,000. To be decided with the owner before the catalog is seeded: use the old names as they are, or clean them (for example "KJ _x0009_Bolognese" has a tab character in its name).

### 8.2 Basket rule of the old file (14 December 2026)

Found by counting bills with the item mapping of 8.1, on all 604 files, and comparing with `item-baskets.json` (326 items):

- A bill carries an item when ANY line of that item is on it, RM 0 lines included. Packaging and crust option lines are left out first. The paid-only variant does not match (its bill count per item is 0.72 of the old file on average; the all-lines variant is 1.000).
- With all lines: the bills of each of the 30 biggest items equal the old file (ratio 1.000), the total is 1,115,301 bills against 1,114,210 (0.1 percent more, the old file leaves out some bills with no counted item), and the top 5 partners agree on 4.63 of 5 on average (paid-only: 2.77 of 5).
- Lift is confirmed: `[bills(A and B) / bills(A)] / [bills(B) / bills(all)]`.
- The old file keeps only items with at least 200 bills, the 10 strongest partners for each, and a partner only with at least 30 bills together.

Answer to open question 2: to switch the page without changing its figures, the pairs use ALL lines (the old rule). Paid-only is a different, stricter number (128,991 pairs against 198,444) and could be added as a separate view later; it should not replace the old one silently. The risk 4 counter (fake pairs from combo parts) therefore becomes: the page says "bills with both items, free combo parts included".

## 9. Gate 1: migration written, tested locally, NOT applied (14 December 2026)

Files, both in `supabase/migrations/` and marked "NOT YET RUN":

- `20261214035644_create_item_sales.sql`: 9 tables, 7 functions, row level security and grants.
- `20261214035740_seed_item_catalog.sql`: the 639 menu items of the old `item-sales.json` (names and categories only, no figures).

Changes from section 3, from what Gate 0 showed:

- Items are saved under the CATALOG name, not the receipt SKU (the receipts carry one dish under many SKUs). `item_catalog` is keyed by name; `sku` is the old file's SKU.
- A bill cut between two files is handled by `save_item_day(..., p_continued)`: the app passes true when the first bill of a file is the last bill of an earlier file for the same outlet-day, and that bill is counted once.
- Pairs are staged: `stage_item_pairs` (chunks under 1 MB, a chunk can be sent again) then `commit_item_pairs` (one transaction, once for each file, guarded by `item_files.pairs_done`). A stopped upload adds nothing. `item_bills` holds the bills of each item and `item_pair_total` the bills of all, so lift can be computed.
- Open question 1: a name the rules cannot join is added by any signed-in user as "Unmapped" and recategorised by an admin (only admins can update the catalog).

Security: same pattern as `day_summary` and `grn_check` (signed in can read and add; delete is admin only on uploaded data; anonymous gets nothing; functions run as the caller; each has its own statement time limit).

Tested on a local Postgres (WASM) with stubs for the Supabase roles: runs twice without error; the same file twice changes nothing; a continued bill counts once; the monthly rebuild never doubles; the page function returns the shape of the old JSON; lift and share are right; anonymous is denied on every table and function; a non-admin cannot delete uploaded days or edit the catalog. Not yet tested on Supabase itself.

Owner review before it is run (once, in the SQL editor, then run the advisors and test as anonymous):

1. Table and column names, and that `item_catalog` stays editable by admins only.
2. Delete of `item_sales_day` is admin only; the rebuilt tables can be deleted by any signed-in user (they are derived).
3. The undo statements at the top of the first file.
Pass condition of Gate 1 is in section 4.

### 9.1 Gate 1 applied (14 December 2026)

Run on the grn-dashboard Supabase project after the owner's go-ahead, as three migrations: `create_item_sales` (9 tables, 7 functions, policies, grants), `seed_item_catalog_part1` to `part4` (639 rows, sent in four parts), and `item_sales_function_search_path`.

Checked after running:

- The 9 tables exist, all have row level security and 4 policies; anonymous has no select or insert on any of them and no execute on any function; signed-in users can read and call the functions. Every function runs as the caller and has its own time limit.
- Tables are empty except `item_catalog`: 639 rows, and a checksum of every name, SKU, category and size equals the source file.
- A rolled-back test on the real database: a file saved once, the same file again changed nothing, a continued bill counted once, the page function returned the old JSON shape with the category from the catalog. Nothing stayed in the tables.
- Advisors: the first run showed 7 new warnings (mutable search_path on the new functions). Fixed by `alter function ... set search_path = ''` and the advisor was run again: no finding about the new objects. The findings that remain were there before (two backup tables without policies, `is_admin` and `handle_new_user` callable as security definer, leaked password protection off in Auth).
- Database size 250 MB (was 249 MB).

Not tested: a request with a real anonymous API key (checked through privileges, not through a request), and a signed-in non-admin user against the policies (tested on the local copy only).

## 10. Gate 2 in progress: code written, tried without Supabase (14 December 2026)

Code (all new, tested with 12 more tests; 164 tests pass and the type check is clean):

- `src/lib/item-sales-upload.ts`: turns a file into days under catalog names, refuses a file with other filters or that does not add up, compares a file with the saved ones (overlap blocked, one bill shared at the edge counted once), cuts the pairs into chunks.
- `src/lib/item-sales-db.ts` and `item-sales-run.ts`: the saving (ledger row `pending`, one `save_item_day` for each outlet-day, ledger `saved` last, pairs staged and committed, monthly rebuild at the end). A stopped upload can be run again: saved days are skipped, the pairs are redone.
- `src/components/item-sales-upload.tsx`: the live "POS items" card and its result list on the Upload page. `src/lib/item-catalog-names.ts`: the 639 names for the mode without Supabase.
- Upload page: new column **Item sales** (logo when saved, "Read, not saved" when only read this visit).

Tried on port 3200 (no Supabase, so read only) with 5 real receipt files, one of them twice: all read, a repeated file recognised, a count and a net for each file, left-out names listed. No console errors. Not yet tried with Supabase (port 3000), where it saves.

Finding to decide before real data is loaded: the 46 HQ outlet scope leaves out about 18 Malaysian US Pizza outlets that the old `item-sales.json` included (64 outlets). With the HQ scope the totals are about two thirds of the old file (net RM 32 million against 47.7 million). The page of the old file was "chain total, Malaysia outlets". Options: keep the HQ 46 (simple, but the figures will differ from the old page), or use all Malaysian US Pizza outlets (same figures as before; leaves out Singapore, Manhattan Fish Market and test names).

### 10.1 Decision: item sales use the 46 HQ outlets (14 December 2026)

The owner chose to keep the 46 HQ outlet scope (the same rule as every other page). Consequences:

- No code change: `prepareItemFile` uses the HQ scope; outlets that are not HQ are listed in the Upload result and left out.
- The figures of the new Item sales page are lower than the old `item-sales.json` (about two thirds in net, RM 32 million against 47.7 million for the same months). This is by design. The old page showed 64 Malaysian outlets.
- Gate 4 pass condition changes: "the page shows the same figures as before" becomes "the page shows the same figures as the 46 HQ outlets of the receipts". The parity check of Gate 0 was run for both scopes (the HQ version: 88 of 639 items match the old file, because the old file has more outlets), so the parity target for the page is the dry-run result for the HQ scope, not the old JSON.
- The page should say which outlets it covers ("46 HQ outlets") so nobody compares it with the old numbers.

### 10.2 First upload with Supabase, port 3000 (14 December 2026)

One real file (30 November, 4,430 lines) uploaded by the owner's signed-in session. Expected from the dry run under the 46 HQ scope: 7 outlet-days, 219 bills, RM 10,121.82 net, 217 bills for the pairs, 791 pairs, 129 items. Found in Supabase after the upload: 7 rows in `item_sales_day` (219 bills), RM 10,121.82 net in both the daily and the monthly table, 791 rows in `item_pairs`, 129 in `item_bills`, `item_pair_total` 217, the ledger row `saved` with `pairs_done`, nothing left in the staging tables, every saved name in the catalog.

The same file uploaded again under another name (same content) changed nothing: the result said it was saved before and the counts stayed the same. This data is real and was kept as the start of the backfill.

Seen, not caused by this work as far as is known: the Upload page of the signed-in session showed "Error" in the sync badge and "canceling statement due to statement timeout" (code 57014) when loading the saved outlet days from `datasets`. The item upload does not depend on that list, so it worked. The Item sales column could not be checked because that list did not load. Wording to improve: the shared result dialog says "1 was added" also for a file that was already saved.

### 10.3 The Upload page timeout (14 December 2026)

Cause found: not item sales. The Upload page loads every saved day in full (about 15,367 rows of `datasets_light`). `datasets` is 177 MB, about 156 MB of it TOAST (each `data` is about 8 KB stored, about 30 KB uncompressed). The view runs `jsonb_set` on every row. Measured: a 500-row page of the view took 9.4 s on a cold cache and 2.5 s warm (the `authenticated` role stops at 8 s), the raw table 169 ms, and a 60-row page with the app's real filters 30 to 280 ms warm. So the first pages after the database has been idle exceed the limit, the app halves the page and retries, and the load can take minutes ("125 of 15,367 outlet days") with repeated HTTP 500 (code 57014). The item upload does not use this list, so it was not affected.

Not fixed here. A separate task was proposed: let the Upload table read a light source (`day_summary` extended) and fetch a full day only when needed. Until then the Item sales column cannot be seen on the real data, but its key was checked: it builds "OUTLETKEY|yyyy-mm-dd", the same as the saved ids.

### 10.4 Bill series: a false overlap found before loading all of November (14 December 2026)

Before sending the other 47 November files, all 48 were run through the same checks as the upload (read, compare with the files before it). One file (`n14`, TANJUNGTOKONG on 13 November) was blocked as an overlap of the file before it. It was a false alarm: that day also has one bill from a second series (`026S/00797`), and the overlap check used one lowest and one highest number for the whole day, so the low number of the second series (797) made the range look like 797 to 39,945. The two files really share only one bill (`026/39915`, a bill cut between two files).

Fix: bill numbers are now grouped by series (the text before the last "/"), and the overlap and the cut-bill rule are checked series by series. The parser keeps `series` for each outlet-day (replacing `minBill` and `maxBill`), `DayMeta.series` is what the ledger stores, and a day saved by the first version (only `min` and `max`) is still read. The ledger row of the first uploaded file was corrected in Supabase to the new form (same 7 days). Tests: 169 pass, type check clean.

Expected November under the 46 HQ scope, all 48 files in order: 0 blocked, 1,290 outlet-days, 59,175 bills (22 bills continued across files, counted once), RM 2,621,497.11 net, 474,430 item lines. After the upload, Supabase must show the same.

Not done: the other 47 files were not uploaded, because the Upload page did not finish loading its saved days (it waits for every full day before it shows the page, see 10.3), and the page is the only place of the upload card.

### 10.5 November loaded through the Upload page (14 December 2026)

All 48 November receipt files (the first one earlier, 47 in four batches of 12, 12, 12 and 11) were uploaded on port 3000 by the owner's signed-in session. Every file was added, none blocked or failed. Found in Supabase, against the dry-run expectation under the 46 HQ scope:

| | Expected | In Supabase |
|---|---|---|
| Files saved, pairs done | 48 | 48, 48 (none pending or blocked) |
| Outlet-days | 1,290 | 1,290 (43 outlets) |
| Bills | 59,175 | 59,175 |
| Net sales | RM 2,621,497.11 | RM 2,621,497.11, the same in the daily and the monthly table |
| Bills for the pairs | 58,898 | 58,898 |

Also: every saved name is in the catalog; the staging tables are empty; the most files on one outlet-day is 2 (a day split over two files); `item_sales_page()` takes 67 ms and returns 6,965 monthly rows' worth. The new Item sales column shows the Zeoniq logo on the November days in the Upload table.

Size: the item tables for one month are small (daily 2.4 MB, monthly 2.6 MB, pairs 3.2 MB), but the two staging tables had grown to 16 MB (their indexes) from inserting and deleting rows for every file; they were emptied with TRUNCATE (16 kB now). Database size 272 MB after (250 MB before). Estimate for the 11 months: about 27 MB daily + 29 MB monthly + the pairs for the whole period (about 11,573 pairs from one month, more months add less) so about 100 MB, which brings the database to roughly 350 MB, above the 330 MB mark of the plan (the limit is 500 MB). To decide before the backfill: make the staging tables UNLOGGED or truncate them after each upload run, and think about keeping `item_sales_month` smaller.

### 10.6 Staging tables made lean (14 December 2026)

Problem: after one month of files the two staging tables were 16 MB, nearly all index space left by inserting and deleting the pairs of every file (about 2,400 live rows, 21,000 dead). Fix, run on Supabase as `item_sales_staging_lean` (file `20261214055637_item_sales_staging_lean.sql`, and the same in the create file for a fresh run): the two tables are UNLOGGED (staging rows are not needed after a crash, a stopped upload sends its pairs again) and have their own autovacuum setting (clean after 200 dead rows, not after 20 percent of a table that is almost always empty).

Checked: both tables are unlogged with the setting, still have row level security and 4 policies each, anonymous has no access; a rolled-back test through `stage_item_pairs` (a chunk sent twice) and `commit_item_pairs` (second commit refused) worked; the real data is unchanged (48 files, same bills and pairs). Tested on the local copy first (29 checks pass).

Not yet measured: the size after the next batch of files. Watch the two tables (`pg_total_relation_size`) after the first backfill month; if they grow again, truncate them between months (they are empty between uploads).

### 10.7 October loaded; the first staging fix did not hold (14 December 2026)

October (54 files, uploaded in four batches on port 3000) was checked against a simulation of the same files run after the saved November (all 102 files in order, 0 blocked): 1,333 new outlet-days, 69,099 bills (26 continued across files, counted once), RM 2,970,722.06 net, 68,825 bills for the pairs. Supabase after the upload: 102 files saved with pairs done, none pending or blocked; 2,623 outlet-days (1,290 + 1,333), 128,274 bills (59,175 + 69,099), RM 5,592,219.17 net (the same in the daily and the monthly table), pair total 127,723 (58,898 + 68,825). Everything matches.

The staging fix of 10.6 (unlogged + autovacuum setting) did not hold: after the 54 files the two staging tables were 25 MB again (26,095 dead rows, almost all of it the primary-key indexes; autovacuum had run). The database went from 258 to 291 MB. Cause: each file inserts its pairs in random key order and deletes them again, the index pages split and are never given back. Fix: the staging tables are tiny and short-lived, so they have no primary key or index now (`20261214060615_item_sales_staging_no_index.sql`, also in the create file); the chunk is deleted before it is inserted again so no duplicates are possible; they were truncated. Tested on the local copy and run on Supabase; the real data is unchanged, security unchanged, a rolled-back stage and commit test works (a pair sent as [a,b] and [b,a] adds up).

To check: the size of the two staging tables after the next month; if they still grow, drop the staging step and send each file's pairs in one call. The size of the item tables after two months: daily 5.0 MB, monthly 5.3 MB, pairs 4.0 MB (15,694 pairs).

## 11. Gate 3 done: the backfill, January to November (14 December 2026)

Each month was simulated first (the same checks as the upload, 0 blocked) and then uploaded in batches of about 13 files on port 3000; after each month Supabase was compared with the simulation and matched exactly every time (files, outlet-days, bills, net in the daily and the monthly table, pair total).

| Month | Files | New outlet-days | Bills | Net (RM) |
|---|---|---|---|---|
| January | 54 (+1 Singapore-only, refused) | 1,271 | 81,076 | 3,175,156.75 |
| February | 48 (+1 Singapore-only, refused) | 1,222 | 71,910 | 3,150,205.42 |
| March | 49 | 1,364 | 70,603 | 2,957,664.95 |
| April | 55 | 1,320 | 78,030 | 3,123,346.59 |
| May | 62 | 1,351 | 84,279 | 3,446,973.49 |
| June | 58 | 1,299 | 77,104 | 3,256,403.16 |
| July | 62 | 1,394 | 80,059 | 3,455,701.97 |
| August | 61 | 1,395 | 76,633 | 3,374,510.20 |
| September | 51 | 1,319 | 64,590 | 2,734,666.64 |
| October | 54 | 1,333 | 69,099 | 2,970,722.06 |
| November | 48 | 1,290 | 59,175 | 2,621,497.11 |
| **Total** | **602 of 604 files** | **14,558** | **812,558** | **34,266,848.34** |

The two files that were not saved only hold Singapore outlets (none of the 46 HQ outlets), so the upload refuses them by design. Final state: 602 files saved with pairs done, none pending or blocked, 11 months, every name in the catalog, pair total 810,036.

Pass conditions: every month ties to the dry run (yes, exactly); the database stays under 330 MB (320 MB, was 250 MB before item sales); no new timeouts on other pages from this work (the Upload page timeout is the older problem of 10.3). Sizes: `item_sales_day` 29 MB, `item_sales_month` 28 MB (102,499 rows), `item_pairs` 11 MB (48,728 pairs, fewer than the 100,000 to 250,000 estimated, so no pruning is needed), staging 32 kB. `item_sales_page()` for the 11 months takes about 2.3 s.

Staging note: the no-index version kept the staging tables small only after they were truncated between months (the heap grew to 7 to 12 MB inside a month); they were truncated after May and March. It is not a problem at this size, but if the backfill is repeated the staging step should be replaced by one call for each file.

## 12. Gate 4: the Item sales page reads Supabase (14 December 2026)

What was built (migration `20261214075522_item_sales_baskets.sql`, run on Supabase; tested on the local copy first):

- The old basket file also carried, for each item, the items on a bill with it (`i`) and the net of such a bill (`v`), and for each month the bills, the items on a bill and the net of a bill. These sums can only be made while a file is read, so the upload now computes them (`prepareItemFile` returns `basket`; the parser keeps the net of each SKU on a bill) and adds them with `add_basket_stats`, once for each file (`item_files.stats_done`). New: columns `item_bills.size_sum` and `net_sum`, table `item_basket_month`, functions `add_basket_stats` and `item_baskets_page` (the whole basket card in one call, in the shape of the old JSON). Items on a bill leave out add-ons and combo names, as the old page said; the net of a bill is the net of its counted items.
- Backfill: the sums for the 602 saved files were computed from the receipts with the same code and added once (621 items; control totals checked in Supabase: size sum 9,742,024 and net sum RM 134,048,812.81, 11 months, bills 810,036 = the pair total), all 602 files marked `stats_done`.
- `src/lib/item-sales.ts`: `useItemSales` calls `item_sales_page` for each channel that has a platform (only POS today) and `useBaskets` calls `item_baskets_page`; the JSON files are no longer read. `ITEM_SALES_READY` is true when Supabase is connected. Without Supabase the page shows "Supabase is not connected" and empty cards. The old JSON is not kept as a fallback (the files hold real figures and are outside the repository).
- The page says "in the 46 HQ outlets" in the subtitle and the basket note (decision 10.1). The Item sales page opens at once: `data-gate.tsx` lets it through without waiting for every saved day (it uses none), so it no longer depends on the slow Upload load.
- The upload card adds the basket sums after the pairs (and for a file saved before this change, it adds only what is missing). The staging step is skipped when the pairs of a file are already added.

Figures to know: the basket answer is 168 KB and takes about 0.16 s; the page answer for the year about 2.3 s; items on a bill by month 2.73 (January) to 2.98 (May), the same range as the old page.

Tests: 172 pass, the type check is clean. Checked in the browser: see the entry of the log.

### 12.1 Browser check of Gate 4 (14 December 2026)

On port 3000 with the owner signed in: the Item sales page opens at once and shows the real figures: RM 34,266,848 net, 2,719,720 units, 621 items (212 still selling in November), top item US Favourite Beef Pizza (Large) at 6.3% of net sales, "45 of the 46 HQ outlets" with data, January to November. The "What customers buy with it" card shows for the first item 63,630 bills, 2.64 items and RM 65.57 on an average bill with it, its partners with the share of bills and the lift (Creamy Mushroom Soup 10.8% of bills, Aloha Pizza (Large) 8.7%, Thin Crust 2.0 Pizza (Large) 6.5% at 5.0 times more likely than average), the basket trend chart (items per bill 2.73 in January to 2.98 in May, net per bill) and "810,036 bills in the 46 HQ outlets". Fixed one leftover word ("45 outlets in Malaysia" now says "45 of the 46 HQ outlets"). 172 tests pass, type check clean.

The console still shows the older Upload-page problem (statement timeout, HTTP 500) from the provider loading every saved day in the background; the Item sales page does not use it. One HTTP 404 in the console was not traced.

Gate 4 pass condition, adapted in 10.1: the page shows the figures of the 46 HQ outlets from the receipts (RM 34,266,848 equals the sum of the saved months), loads in a few seconds and without the slow all-days load. The old JSON is gone as a fallback by choice (real figures outside the repository).

### 12.2 Independent check against the POS Product Sales figures (14 December 2026)

Risk 2 of the plan (incomplete data that looks right) asked for each outlet-day of the receipts to be compared with the POS sales of that day. Done in Supabase against `datasets.data.sales.net` (the Product Sales Listing, a different Zeoniq report that was uploaded for the stock pages). All 14,558 item outlet-days have a matching day in `datasets`; 11,980 of them have a POS net above zero. On those days: item net RM 28,022,415 against POS net RM 28,832,657, so the receipts are 2.81 percent lower, the median day is 2.80 percent lower, 11,891 of 11,980 days are within 5 percent and none is more than 10 percent off. By month the gap is between 2.6 and 3.3 percent. The gap is what the old rules leave out on purpose (packaging, about 2.7 percent of net), so the item figures agree with the POS figures to about 0.1 percent after that.

Not checked: 2,578 outlet-days (1 January to 12 September, almost all of August) have no POS sales in the app (the Product Sales Listing was not uploaded for them), so they have nothing to compare with. Their item figures come from the same receipts and the same checks as the rest.

### 12.3 Why item sales differ from the Zeoniq sales: the bridge (14 December 2026)

The receipts were broken down again for every outlet-day (all lines of the 46 HQ outlets, before any name is left out) and compared with the POS Product Sales net in `datasets`:

- Receipt total of all lines = POS net, to the sen. In the 7 months where the POS figure exists for every day (March, April, May, June, July, October, November) the monthly totals are equal to the ringgit (for example November RM 2,691,393 on both sides). In a random sample of 53 outlet-days from January, February and September, 53 matched to the sen.
- The item sales are that total minus two things left out on purpose: takeaway packaging (RM 978,772 for the year, 2.78 percent of net) and names that are no menu item (tumblers, delivery fee, add-ons without a name and similar, RM 15,201, 0.04 percent). Year, 46 HQ outlets: receipts RM 35,260,821 = item sales RM 34,266,848 + packaging RM 978,772 + non-menu RM 15,201 (+ rounding). The crust option lines are RM 0.
- So nothing is missing or double counted. The 2.8 percent difference is a rule (the old page left packaging out too). If the owner wants the item total to equal the POS total, packaging can be saved and shown as its own item.
