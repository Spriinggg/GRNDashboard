# Database pipeline: impact and risk analysis

Status: for review. Nothing in this document has been built or run against the database. Every number below was measured read-only on the
`grn-dashboard` Supabase project on 15 December 2026.

## 1. Why this exists

Every page waits for all saved outlet days (17,404 days, 337 MB of JSON) before it draws anything. A boss complaint about the loading
screen started this. The goal is to make pages open quickly without changing a single figure and without any chance of losing data.

## 2. What was measured

| Measurement | Result |
|---|---|
| Saved outlet days (HQ outlets, with a date) | 17,404 |
| Full JSON size | 337 MB |
| Without stock movement (`mv`) | 113 MB |
| Without `mv` and `items` | 25 MB |
| Slim (without `mv`, `items`, `grns`) | 18 MB, about 1.1 KB a day |
| Cost to compute the day summary for every day in SQL | 31 s (1.8 ms a day) |
| Cost to build the slim JSON from `datasets` for one month (1,424 days) | 0.68 s |
| Cost to build the slim JSON for the whole year in one query | 17.5 s |
| Statement timeout for the app (`authenticated` role) | 8 s |
| `day_summary` rows vs days | 15,923 rows for the 46 HQ outlets, which equals their 15,923 days. The other 1,481 days belong to 17 closed, non-HQ outlets that the app ignores on purpose (corrected on 15 Dec: an earlier version of this table said they were real outlets) |

The existing `datasets_light` view only removes `counts`, which is already emptied when a day is saved, so it saves nothing today.

### Which page needs which part of a day

| Tier | Contents | Pages |
|---|---|---|
| Summary | one short row a day | Discipline |
| Slim | sales, platforms, channels, name and date | Sales, Sales by channel, Sales by outlet |
| Items | slim plus `items` (stock count lines) | Dashboard, Outlets, Variance, Anomalies |
| Full | everything including `mv` and `grns` | P&L, Outlet performance, GRN checks, Upload, the bell in the top bar for the month to date |

## 3. What is proposed

**Step 1. Keep `day_summary` correct automatically.** A database trigger writes the summary row whenever a day is saved or deleted. The
"Build summary" button is removed because there is nothing left to build by hand.

**Step 2. Tiered loading.** A physical `day_slim` table (same trigger) holds the slim copy of each day. Pages that only need sales open
from about 18 MB. Pages that need more ask for the next tier for the dates they show.

Both steps are additive. No existing row in `datasets` is changed or deleted.

## 4. Findings from the investigation

1. **The summary drifts today.** It is written only by the browser at upload time, with no trigger. Compared with the data, 20 rows
   differ on `has_grn`, 4 on `counted`, 2 on `variance`. The 1,481 days without a row are the closed non-HQ outlets and are expected, so the table is complete for the
   46 HQ outlets, only stale in 26 rows. The rebuild button exists because nothing keeps these rows current.
2. **SQL and TypeScript give the same answer in almost every case.** Over 15,804 rows whose summary is newer than the day: `has_ded`
   0 differences, `counted` 4, `n_counts` 4, `has_grn` 20, `variance` 2. The four `counted` rows have `nCounts = 1` and a real items array in the
   day, but the summary says "not counted". So the stored summary was wrong, not the SQL.
   **Resolved (investigated on 15 Dec 2026):** all 26 differing rows (20 `has_grn`, 4 `counted`, 2 `variance`, with overlap) have the same pattern. The summary row was
   built on 7 Dec; the day was saved again on 9 Dec by an upload (a stock count or movement with GRN lines was added); and the summary row was never rewritten. The SQL rule is right:
   the 20 `has_grn` days all hold lines such as "(GRN/26/0008392) STOCK RECEIVED", which the TypeScript test `/GRN/i` also matches, and in every other
   month every day with such lines has `has_grn = true` (about 4,000 days, 0 exceptions). A likely cause is a browser still running an older copy of the app that did
   not write the summary, plus the fact that the summary write is a silent second step. The trigger removes this class of fault.
3. **`datasets.updated_at` is not refreshed by the app's saves.** About 2,700 August and September days were re-saved on 15 December, yet only 557 rows carry
   that date (new rows). There is no trigger. So `updated_at` cannot be trusted to detect change, which also blocks any browser cache.
4. **A view for the slim copy is too slow to rely on.** Removing keys from a JSON value makes the database read and decompress all of it. One year costs
   17.5 s of database time every time someone opens a page, and a single request for it would hit the 8 s limit.
5. **The save path writes the whole day back.** `cloudSave` upserts `{...day, counts: {}}` as `data`. Whatever the browser holds for a day is
   what the database will keep.
6. **The shared store skips days it already holds.** `fetchNow` and `absorb` ignore an id that is already in the store, so a slim day would
   block a later full load.
7. **Upload loads every day first** (`ensureRange(NO_SPAN)`) so that a day is never saved over with only part of what it had. That protection
   disappears if a slim day can be in the store.
8. **The bell in the top bar runs on every page.** `useAlerts` asks for the month to date and reads `items` and the movement for it.

## 5. Risk register with 5W solutions

Severity: Critical = can lose or corrupt data. High = wrong figures. Medium = broken feature or slow. Low = housekeeping.

### R1 (Critical). A slim day is saved back and wipes `mv` and `items`

- **What:** the browser keeps a slim day, the user uploads a file for that outlet and day, and `cloudSave` writes the day without stock movement and stock count.
- **Why:** the save replaces the whole `data` value, and the slim day has no `mv` or `items`.
- **Where:** `data-provider.tsx`, `cloudSave` (the `datasets` upsert) and `handleFiles` (the load before merging).
- **When:** any upload while the store holds slim days, for example after opening a Sales page and then uploading a POS file.
- **Who:** any signed-in user who uploads.
- **How to remove the risk (three layers):**
  1. *App:* upload loads the **full** day only for the days the files touch (not all 17,404), so the merge starts from complete data. This is also faster than today.
  2. *App:* every day in the store carries a `tier` tag. `cloudSave` refuses to save a day that is not full and reports it with the SweetAlert2 error dialog.
  3. *Database:* a `BEFORE UPDATE` trigger on `datasets` rejects a write that removes a non-empty `mv` or `items` that the stored day has. A real stock movement re-upload replaces `mv` with a non-empty one, so it still passes.

### R2 (High). A page shows zero or blank figures from a slim day

- **What:** Dashboard variance, Outlets or Variance read a day that has no `items` and draw 0 instead of an error.
- **Why:** all pages share one store, and the current gate waits for everything so no page ever sees a partial day.
- **Where:** `data-gate.tsx`, `data-provider.tsx` (`fetchNow`, `absorb`), and every page that reads `items` or `mv`.
- **When:** a user opens a Sales page (slim), then moves to the Dashboard in the same session.
- **Who:** all users.
- **How:** a route-to-tier table (section 2) used by the gate, so a page is held until its tier is complete for its dates. `absorb` merges by tier and upgrades a day instead of skipping it.
  A test compares the figures of every page before and after, to the cent (section 7).

### R3 (High). The trigger fails and uploads stop

- **What:** an error in the trigger makes the `datasets` upsert fail.
- **Why:** a trigger runs inside the same statement as the save.
- **Where:** `datasets` upsert from the browser, batches of 20 rows.
- **When:** an unexpected shape of data, for example `events` not being an array (this already happened in testing: one day had a scalar `items`).
- **Who:** the uploader.
- **How:** the trigger reads defensively (type checks as in the measurement queries), wraps the summary and slim work in an exception block that records the id in a
  small `sync_errors` table and lets the save succeed, and a daily check lists any id whose summary is missing. Cost is 1.8 ms a day, so a batch of 20 adds about 40 ms.

### R4 (High). The SQL rule drifts from the TypeScript rule

- **What:** the summary shows a different `has_grn`, `counted` or variance than the pages compute.
- **Why:** the rule exists twice (`daySummaryRow` in TypeScript, the trigger in SQL). It already differs on 26 rows.
- **Where:** `checks.ts`, `calc.ts` (`dayChecks`, `totVar`), the new trigger function.
- **When:** whenever either side is changed later.
- **Who:** the developer who edits the rule.
- **How:** the SQL function becomes the single source for the summary table and the TypeScript write is removed. `day-summary.test.ts` gets a parity test that feeds the same
  days to both. The 20 `has_grn` rows are investigated first (Q1).

### R5 (Medium). A slim view overloads the database

- **What:** every page open costs up to 17.5 s of database time.
- **Why:** key removal needs the whole JSON to be read and decompressed (finding 4).
- **Where:** the database, for every user at once.
- **When:** each first load, and every retry after a timeout.
- **Who:** all users, and the Free plan limits.
- **How:** a physical `day_slim` table filled by the same trigger, so reading it is a plain table scan of 18 MB. It costs about 18 MB of storage (321 MB used of 500 MB on the Free plan).

### R6 (Medium). Free plan limits and auto-pause

- **What:** more storage, and the project pausing after a week without activity.
- **Why:** Free plan (500 MB, pauses when idle).
- **Where:** the whole project.
- **When:** after step 2 (about 340 MB) and as data grows about 28 MB a month in full.
- **Who:** the owner of the Supabase organisation.
- **How:** monitor size monthly. Slim data grows far slower than full data. A move to Pro is advised before the system is relied on daily (already noted in the earlier plan check).

### R7 (Medium). `updated_at` cannot be trusted

- **What:** nothing can tell that a day changed, which a cache or a freshness check needs.
- **Why:** no trigger refreshes `updated_at` on update (finding 3).
- **Where:** `datasets`.
- **When:** needed from the first cache or sync check.
- **Who:** developer.
- **How:** add a `BEFORE UPDATE` trigger that sets `updated_at = now()`. It touches no data. Build it with step 1 (small, additive).

### R8 (Medium). Security of the new objects

- **What:** a new table that any user can write to, or a function that anyone can call.
- **Why:** the advisors already warn about `SECURITY DEFINER` functions callable by `anon`.
- **Where:** `day_slim`, `day_summary`, the trigger functions.
- **When:** at creation.
- **Who:** every signed-in user, and anonymous callers.
- **How:** row level security on, select for `authenticated` only, no insert or update policy on `day_slim`. The trigger function is `SECURITY DEFINER` with a fixed `search_path` and `EXECUTE` revoked from `public` and `anon`.
  After the TypeScript write is removed, the insert and update policies on `day_summary` are dropped as well.

### R9 (Medium). Backfill exceeds the 8 s limit or races with live saves

- **What:** filling 17,404 days takes about 50 s.
- **Why:** the app role has an 8 s statement limit, and users may upload during the fill.
- **Where:** the migration that fills `day_summary` and `day_slim`.
- **When:** the first deployment.
- **Who:** whoever runs the migration, and any uploader at that moment.
- **How:** create the triggers first (so new saves are already covered), then fill month by month with upserts under the owner role (2 minute limit), and finish with the parity query.

### R10 (Medium). The bell keeps loading items on every page

- **What:** a Sales page still pulls `items` and `mv` for the month to date through the alerts.
- **Why:** `useAlerts` runs in the top bar on every page.
- **Where:** `use-alerts.ts`.
- **When:** every page, every user.
- **Who:** all users.
- **How:** accepted for the first release (about one month of days, small in the first half of a month). The later improvement is to compute alerts from the summary and totals tables.

### R11 (Low). Rollback and release safety

- **What:** needing to undo quickly.
- **Why:** the release touches the main read path.
- **Where:** app and database.
- **When:** if figures differ or load fails.
- **Who:** developer.
- **How:** a per-page switch (`SLIM_PAGES` list) so a page can go back to the full tier with one edit. Database changes are additive (`drop trigger`, `drop table`) and leave `datasets` untouched.

## 6. Effects after the change

- **Faster:** Sales pages open from about 18 MB instead of 337 MB. Discipline opens from the summary alone and stays correct without a button.
- **Fewer failures:** the 8 s timeouts and the retries on heavy pages go away, because the heavy reads become small reads.
- **Same figures:** Sales pages already compute from `sales`, `platforms` and `channels` only, which the slim copy keeps. Nothing about how figures are calculated changes.
- **Upload gets faster too:** it loads only the days a file touches, not all days.
- **Costs:** about 18 MB more storage, two small triggers to maintain, and one more concept (tiers) in the data provider.

## 7. Test and release plan

1. **Parity (database):** SQL result equals the stored rule for every day, with the 26 known rows explained.
2. **Figure equality:** export net sales per month, outlet and channel from the full tier and from the slim tier and compare to the cent. Same for the Discipline counts.
3. **Safety tests for R1:** upload a POS file after opening a Sales page and check `mv` and `items` are intact; try to save a slim day and confirm both the app and the database refuse.
4. **Load timing:** first load of Sales, Dashboard and P&L before and after, on a cold browser.
5. **Order of release:** (a) `updated_at` trigger, (b) summary trigger and backfill, remove the button, (c) `day_slim` and tier loading for the three Sales pages only, (d) items tier for Dashboard and Variance, (e) the rest.
   Each stage is released alone and checked before the next.

## 8. Open questions for the reviewer

- **Q1 (answered):** the 20 rows where `has_grn` differs are stale summary rows, not a rule difference (see finding 2). The SQL rule stands.
- **Q2:** approve a physical `day_slim` table (recommended) instead of a view.
- **Q3:** approve the database guard that rejects a write which would remove `mv` or `items` (R1, layer 3).
- **Q4:** approve the `updated_at` trigger (R7).
- **Q5:** is it acceptable for the Sales pages to open first and the bell to fetch the month to date in the background (R10)?
