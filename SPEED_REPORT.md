# Speed report: "Loading your data" (15 Dec 2026)

Tested on `localhost:3000` (Next.js dev server, so slower than production) against the real Supabase project, signed in as the user. Timings are from page open until the page is drawn, in one browser, one run each unless stated. Treat them as a guide, not a benchmark.

## 1. What was found

| # | Finding | Evidence |
|---|---|---|
| 1 | **The first step, "Reading the list of saved outlet days", was the real bottleneck, and it can fail.** It read `id, outlet_key, date_iso, data->>'nCounts'` from `datasets`. `nCounts` lives inside the big `data` column, so the database had to open the whole column of every day. | A page of 1,000 rows at offset 8,000 took **7.5 s**; at offset 16,000 it took **15.5 s** (database measurement). The app role is cancelled after **8 s**, so the deepest pages time out. In the browser: `57014 canceling statement due to statement timeout`, cloud status "Error", Dashboard never drew. |
| 2 | The same read from the short `day_summary` table | 1,000 rows at offset 8,000 in **0.3 s**. |
| 3 | The Sales pages loaded **every full day** (337 MB) although they draw only sales, channels and platforms (about 18 MB). `LoadingDays` also asked for every full day on the Sales pages. | Before: 200+ requests, more than 78 s and still loading. |
| 4 | The top-bar bell asked for the whole month to date on every page. | Removed on request. |

## 2. What was changed

Database (all applied, each tested in a rolled-back transaction first):

1. `datasets_touch_updated_at` trigger: `updated_at` now changes when a day really changes.
2. `day_summary` trigger plus backfill: the summary is kept in step inside the same transaction as the save (17,404 of 17,404 days, 0 differences, `sync_errors` empty).
3. `day_slim` table, triggers and backfill: short copy of every day (21 MB, 17,404 rows, identical to `datasets` minus `mv`, `items`, `counts`, `grns`).
4. `datasets_guard_no_shrink` trigger: refuses a save that would remove a non-empty `mv` or `items`. The test found two bugs in the first version (it refused nothing); both fixed and re-tested.

App (`GRNDashboard/src`), each behind a switch:

- `lib/tiers.ts` (new): `NEXT_PUBLIC_SLIM_PAGES=off` sends the Sales pages back to the full days; `NEXT_PUBLIC_FAST_INDEX=off` sends the list of days back to `datasets`.
- `data-provider.tsx`: `readIndex()` reads the list of days from `day_summary` plus the rows without a date, and checks the total equals the number of rows in `datasets` (otherwise it falls back to the old read). New `ensureSlim()` reads `day_slim`. A slim day is tagged `_tier: "slim"`, is replaced by the full day when one is read, and `cloudSave` refuses to save it.
- `data-gate.tsx`: `/sales`, `/sales/by-channel` and `/sales/by-outlet` wait for the short copy; if it fails they wait for the full days as before.
- `loading-days.tsx`: the slim pages no longer ask for every full day.
- `top-bar.tsx`: bell removed (`alerts-menu.tsx` and `use-alerts.ts` are left in place, unused).

## 3. Results

| Page | Before | After |
|---|---|---|
| Sales by channel | 60 to 120 s, or an error (index read cancelled after 8 s) | **5.2 s** (3 runs: 11.7 s first compile, 5.2 s, 5.2 s) |
| Sales by outlet | same | **5.7 s** (8.7 s on the first run) |
| Sales (main) | same | **9.6 s** (first visit, includes compiling the route) |
| Count & GRN (Discipline) | not measured before | 6.9 s |
| Dashboard (full days) | failed with the 8 s timeout in one run; still loading at 78 s in another | **66.7 s**, and it completes, because the list of days now takes about 5 s instead of 40 s or more |
| Requests on Sales by channel | 200+ | 81 (dev mode runs effects twice, so about 45 in production) |
| `datasets_light` requests on a Sales page | 120 to 160 | 7 (only the first week) |

"Before" figures come from two runs before any change (one reached 210 requests at 78 s and was still loading; one failed) and from the database measurements in section 1. A clean run with both switches off was not done.

## 4. Are the figures the same?

Sales by channel and Sales by outlet, "Year to date", slim against full days: the page text is **identical** (3,680 and 3,299 characters, same net sales RM 44,667,068, same settlement RM 40,601,024). `/sales` was not compared line by line; the libraries it uses (`real-sales`, `overview-mock`, `channel-mock`) never read `mv`, `items`, `grns` or `counts`.

## 5. Not done, and what remains slow

- **Dashboard, Variance, Outlets, P&L, Upload still read the full days** (about 60 s here). They need `items`, so the next step is an items tier (25 MB instead of 337 MB), then `mv` on demand.
- **Uploading** still loads every full day first (`handleFiles` calls `ensureRange(NO_SPAN)`). It is safe (it replaces any short day), but slow. Plan: load full days only for the days the files touch.
- **No upload was tested end to end**, because it writes to the live data. The database guard and the `cloudSave` check were tested separately.
- The old `rebuildSummary` button and the app's own `day_summary` write are still there (harmless, same values).
- A React warning that already existed: `LoadingDays` puts a `<div>` inside a `<p>` (hydration warning in the console).
- The Free plan database is 344 MB of 500 MB.

## 6. How to undo

- App: set `NEXT_PUBLIC_SLIM_PAGES=off` and/or `NEXT_PUBLIC_FAST_INDEX=off` (needs a rebuild), or revert the five files above.
- Database: the undo statements are in the header of each file in `supabase/migrations/20261215*.sql`.

## 7. Production build, measured with Playwright (15 Dec 2026)

`npm run build` then `npm run start`, cold browser each time, same signed-in session, read only. Files: `e2e/speed.spec.ts`, `e2e/profile-load.mjs`.

| Page | Dev server | Production build | Downloaded |
|---|---|---|---|
| Sales by channel | 8.9 s | 12.1 s (first run), 9.3 s and 6.3 s (profiled) | 23 to 27 MB |
| Sales by outlet | 9.0 s | 8.6 s | 27 MB |
| Sales | 9.6 s | 7.8 s | 25 MB |
| Count & GRN | 8.7 s | 7.2 s | 14 MB |
| Dashboard (full days) | 72.9 s | 71.6 s | 328 MB |

Production is not much faster than the dev server: the time is spent on data and network, not on compiling. Run-to-run variation is large (6.3 s to 12.1 s for the same page), so read these as a range.

Where the time goes on Sales by channel (profiled twice, production), one step after the other:

| Step | Takes | Data |
|---|---|---|
| 1. List of saved days (`day_summary`, 18 requests one after another) | 2 to 3 s | 1.7 MB |
| 2. First week of full days and each outlet's latest day (`datasets_light`, 7 requests) | about 2 s | 8 MB, not needed by a Sales page |
| 3. Short copy of every day (`day_slim`, 24 requests, 3 at a time) | 2 to 3 s | 18.9 MB |

Ways to cut it (not done): start step 3 straight after step 1 instead of after step 2; read the list of days and the short copy with more requests at once (the number of rows is known, so the pages need not wait for each other); keep days in the browser (IndexedDB, using `updated_at`) so a second visit only reads what changed.

## 8. Sales optimisation (15 Dec 2026, production build)

Three changes in data-provider.tsx: (1) the list of days reads every page of day_summary at once (six at a time) after one count question, instead of one page after another; (2) a page opened on a Sales URL no longer reads the latest week of full days (8 MB, not needed) and starts the short copy of every day straight after the list of days; (3) the short copy is read eight months at a time instead of three.

| Page (production, cold browser) | Before | After |
|---|---|---|
| Sales by channel | 6.3 to 12.1 s | **2.5 to 2.8 s** (one run 5.3 s) |
| Sales by outlet | 8.6 s | **2.8 s** |
| Sales | 7.8 s | **2.6 s** |
| Requests | 56 | 51 |

Figures are still identical between the short copy and the full days (parity tests for Sales by channel and Sales by outlet pass).

Watch out: the Free plan database slows down after heavy back-to-back loads. After two full Dashboard loads (329 MB each) in one test run, the same Sales page took 40 to 55 s and returned HTTP 500 (statement timeout) even for the short copy, with no stuck query and no vacuum running; it recovered by itself within a few minutes (6.0 s, then 2.6 s). Take timings with a pause between heavy runs. It also shows that a page that has to read 329 MB is exposed to timeouts when the database is busy, which supports the items tier for the Dashboard. If the short copy fails, a Sales page falls back to reading every full day, which is the slow path.

## 9. Dashboard reads only the days of the dates picked (15 Dec 2026)

Correction to section 5: an "items tier" would not have helped as I wrote (a day without items is the 25 MB short copy; with items and without mv it is still about 113 MB, and mv is needed for the variance figures). What does help: the Dashboard only uses the days of the dates picked and of the dates before them (for the change), but the data gate made it wait for all 17,404 days. It now opens as soon as the latest week and each outlet's latest day are in (which also covers "Today"), and reads the days of the dates picked itself.

| Dashboard (dev server, cold browser) | Before | After |
|---|---|---|
| Opens (default Today) | 72.9 s, 325 requests, 329 MB | **4.7 to 7.3 s**, 64 to 71 requests, 11 to 12 MB |
| Pick Last 7 days | already loaded | 2.3 s |
| Pick Month to date (1 to 15 Dec) | already loaded | 4.8 to 5.6 s |
| Pick Nov (30 days and the 30 days before) | already loaded | 13 to 25 s (about 2,700 outlet days; the database was slower in some runs) |
| Reached from a Sales page | n/a | 2.0 s |

While the days of new dates load, the cards keep showing the old dates (with the date picker already on the new dates and the line "Loading the days for these dates…"), so no card is drawn from half the days.

Checked by test (e2e/dashboard-parity.spec.ts, e2e/dashboard-from-sales.spec.ts): the text of the whole Dashboard for Today, Last 7 days, Month to date and Nov is identical to the one drawn when every day is loaded (only the footer count of loaded days differs, on purpose), and the same from the Sales page route. The test found three real faults on the way, all fixed:
1. withSalesVersion gave the Dashboard a new key whenever sales changed, which started the page again and lost the dates picked. The Dashboard is no longer wrapped; salesVer is in the results it remembers.
2. The Item sales card showed the figures of the dates before under the new dates while it loaded. It now shows a loading message until its own figures arrive.
3. Shopee commission and ads are spread over a half-month by the sales of the loaded days, so a half-month loaded only in part moved the P&L margin by 0.1 point. The Dashboard now always loads whole half-months at both ends of its range.

Other changes: the Uploads card's "Last upload" is read from day_slim (it used to take it from the loaded days); ensureLatest() in the data provider reads the latest week, each outlet's latest day and counted day, and the checklist for a page reached from a Sales page. Off switch: NEXT_PUBLIC_DASH_BY_RANGE=off.

Still reading every day: Variance, Outlets, Profit & loss, Anomalies, Labour and Upload (about 70 s and 330 MB). The same by-range reading could be applied page by page, with a parity test each. Not measured on a production build.

## 10. Food variance reads only the days of the dates picked (15 Dec 2026)

Same method as the Dashboard (section 9), done for /variance: the data gate no longer waits for every day; the page reads the days of the dates picked, of the dates before them and two weeks either side (as it did already), and draws the new dates once those days are in (hooks/use-applied-span.ts, shared by pages of this kind; RANGE_PAGES in lib/tiers.ts). The Coverage table needs each outlet's last stock count, which can be outside the dates, so it now reads that from the short day summary (day_summary, complete and kept by the database) instead of from the loaded days.

| Food variance (dev server, cold browser) | Before | After |
|---|---|---|
| Opens (default dates) | about 70 s, 330 MB | **5.8 to 6.8 s**, 76 requests, 12.6 to 12.9 MB |
| Pick 2 to 29 Nov | already loaded | 21 s |
| Pick 5 to 25 Oct / 3 to 20 Sep | already loaded | 11 s |

Checked by test (e2e/variance-parity.spec.ts): the text of the whole page for the default dates, 2 to 29 Nov, 5 to 25 Oct and 3 to 20 Sep is identical to the one drawn when every day is loaded (the count of loaded days is masked). The first runs failed only because of the test itself (it read the page too early, a mouse left over a chart showed a tooltip, and the calendar opens on the month last picked).

Pages that cannot use this: Profit & loss (its yearly trend needs every month), Upload (it merges new files with the saved days). Still to look at: Outlets, Anomalies, Labour.

## 11. Outlets: written, switched off until its parity test passes (15 Dec 2026)

Outlets was changed in the same way (reads the days of the dates picked; ensureLatest() for the newest counted day; ensureOutlet(ok) so the outlet card, which adds up every day of its outlet and looks at the seven days before the latest one, reads that outlet's days when it opens). Cold, the first run opened it in 19.5 s (36 MB; the default dates are the last 30 days, about 1,400 outlet days) and changing to a short range took 3.3 to 3.6 s. Its test (e2e/outlets-parity.spec.ts) has NOT passed: the reference pass (every day loaded) timed out because the database was slow (other heavy runs and the app in use at the same time), so nothing was compared. It is therefore left out of RANGE_PAGES in lib/tiers.ts, and Outlets behaves as before (waits for every day). To finish: run the test when the database is quiet, and add "/outlets" back to RANGE_PAGES if it passes.

Also: the saved e2e login session (e2e/.auth/state.json) expires and has to be renewed with npm run e2e:login now and then; delete it when the testing is done.

## 12. Outlets, Anomalies, Labour, summary write, browser copy (16 Dec 2026)

Written and type-checked (tsc passes, 180 unit tests pass). NOT yet run against the live database: the saved test login (e2e/.auth/state.json) had expired, so none of the new parity tests could run. Run `npm run e2e:login`, sign in once, then `npm run e2e`.

- **Outlets**: put back in RANGE_PAGES (lib/tiers.ts). Its parity test (e2e/outlets-parity.spec.ts) is the one that must pass; if it does not, take "/outlets" out of RANGE_PAGES again.
- **Anomaly variance** (/variance/anomalies): reads only the days of the dates picked and 14 days either side (the "undone by an opposite count" rule looks 14 days; same margin Food variance uses). Uses useAppliedSpan, a skeleton the first time and the "Loading the days for these dates" line afterwards. New test e2e/anomalies-parity.spec.ts (2 to 29 Nov, 5 to 25 Oct, 3 to 20 Sep against every day loaded). "Show all days" still loads every day.
- **Labour** (/labor): the page is drawn from its own sample data and uses no saved day, so it is now in OWN_DATA_PAGES (lib/tiers.ts) and opens at once; LoadingDays no longer asks for every day on range, short-copy and own-data pages.
- **Build summary button and the app's own day_summary write removed**: the database trigger keeps day_summary in step (inserts, updates and deletes). cloudSave, deleteDay and clearAll no longer write day_summary; the copy in memory is still updated so Count & GRN shows a new day at once. The "summary incomplete" card now has a Reload button.
- **Browser copy of the short days** (lib/slim-cache.ts, lib/slim-cache-plan.ts, wired into ensureSlim): the short days are kept in IndexedDB for the signed-in person. A later visit reads only the days whose updated_at is newer than the copy (10 minutes of margin), drops days that were deleted, and trusts the copy only if it holds every day the index lists; otherwise it reads from Supabase as before and renews the copy. It is wiped on sign-out (including the 15 minute idle sign-out). Off switch NEXT_PUBLIC_SLIM_CACHE=off. The merge rules have unit tests (tests/slim-cache.test.ts); the IndexedDB part and the speed-up have not been measured yet.

### Profit & loss and Upload: short days with a few extra numbers (16 Dec 2026)

Both pages read every full day only for a few numbers from the long part (mv, items, grns). The database now puts those numbers into day_slim (migration supabase/migrations/20261216013705_day_slim_flags_and_food.sql, APPLIED to grn-dashboard as day_slim_flags_and_food and day_slim_flags_and_food_hasmv_fix, backfilled month by month): `_hasMv`, `_nItems`, `_nGrns` for Upload and `_food` {ok, sales, ideal, actual, grn} for Profit & loss (the same figures as money() and grnValue()).

Checked in the database after the backfill: 17,404 of 17,404 short days carry the new numbers; `_hasMv` is true for 13,702 days, equal to the days that have a movement in datasets; sync_errors is empty; day_slim is 35 MB (was about 21 MB). A day with no data or no movement gives `_hasMv` false and `_food` {ok:false, grn:0}.

App: "/pnl" and "/upload" are now in SLIM_PAGES (lib/tiers.ts), so the data gate waits for the short copy instead of every full day. money() (lib/calc.ts) and grnValue() (lib/pnl-real.ts) read `_food` on a short day; hasMv(), nItems() and nGrns() (lib/calc.ts) read the flags on a short day; the Upload table and its upload cards use them. The two pages no longer ask for every day. SCHEMA in lib/slim-cache.ts is 2, so browser copies made before the backfill are thrown away. Unit tests: tests/slim-day.test.ts (184 tests pass).

NOT done / not proven:
- The figures have not been compared with the old ones yet. e2e/short-days-parity.spec.ts compares the text of both pages from the short days with the text after every full day is loaded; it needs `npm run e2e:login` first.
- Dropping files on Upload still starts by loading every full day ("Checking the days already saved", handleFiles in data-provider.tsx), because a file adds to a day that may already be saved and a short day must never be saved. Loading only the days a file touches means reading each file twice (once to find its days, once to merge) and rewriting the save path, which cannot be tested without writing to the live data. Left as it is.

### Results of the parity tests (16 Dec 2026, dev server, real Supabase)

The reference for "every day" in the tests is now /variance/day, which really reads every full day (Profit & loss no longer does, because it reads the short days). With that reference all of these pass: Outlets (page and outlet card, default, 3 to 5 Nov, 5 to 25 Oct), Anomaly variance (2 to 29 Nov, 5 to 25 Oct, 3 to 20 Sep), Food variance, Dashboard, Dashboard from a Sales page, Sales by channel and by outlet, and the new Profit & loss (default, 2 to 29 Nov, 5 to 25 Oct) and Upload test. Faults found and fixed on the way: Upload's outlet count read `d.items` (now `_nItems` on a short day, in outletsOf), and two test mistakes (Profit & loss was used as the "every day" reference after it stopped reading every day; the Outlets test read the page before its charts were drawn).

| Page (dev server, cold browser) | Before | Now |
|---|---|---|
| Profit & loss | about 71 s, 330 MB | 6 to 8 s, 9.5 to 14 MB |
| Sales by channel / by outlet / Sales | 6 to 12 s | 5.7 to 7.5 s (dev server, 9 to 21 MB) |
| Outlets | about 70 s, 330 MB | 13 to 15 s, 36 MB |
| Anomaly variance | about 70 s, 330 MB | 9 s, 11 MB; other dates 11 to 25 s |
| Dashboard | 72.9 s | 4.8 s |
| Browser copy, Sales by channel, second visit | 12.2 MB, 24 short-day requests | 3.9 MB, 1 request, 5.5 s, same page text (e2e/cache.spec.ts) |

Still not done: dropping files on Upload loads every full day first; Outlets opens slowest of the fast pages (the default is the last 30 days of 46 outlets, 36 MB); the production build was not measured; Labour has no test (it uses no saved day); the first Upload open took 14 s and 113 requests in one run (not investigated). The e2e login in e2e/.auth/state.json should be deleted when testing is finished.

### Upload reads only the days the files touch (16 Dec 2026)

handleFiles (data-provider.tsx) no longer loads every full day before merging. It reads the files once into a copy of the store (quiet: nothing is shown or kept) to find the days they touch, loads those days in full plus two weeks either side of them for each outlet (for the anomaly check), then reads the files again for real. If that fails, or a touched day is still a short copy afterwards, it loads every saved day and reads again, as before. A short day is never saved (cloudSave and the database guard refuse it).

Live test with one real file, backed up first: Ampang/Stock_Movement_Ampang_2026-11-25.xlsx (Ampang, 25 Nov), through the Upload page with the saved login (e2e/upload-lazy.spec.ts, UPLOAD_FILE=<path>). The upload read and wrote about 0.7 MB (one datasets_light request) instead of loading 330 MB, and saved: the file name was added to the day, upBy and upAt changed, and everything else in the day (28 items, 81 movement entries, sales) was identical (md5 of the day without upAt, upBy and files was the same). day_slim and day_summary followed in the same transaction, `_food` was the same as before, sync_errors stayed empty and the day count stayed 17,404. The test footprint was then rolled back (the day restored to its backup, the backup table dropped).

Not tested: a stock count or GRN file, a file that touches many outlets or days, and the fallback path (it needs a failure to happen).

### Migration files and production build (16 Dec 2026)

Every migration file now starts with a unique 14-digit version. The ones applied through Supabase carry the version recorded in the project's migration history (for example 20261215061145_day_slim.sql); 20261207000001 and 20261207000002 (day_summary, shopee_invoices) were run from the SQL editor and are not in that history, so they got placeholder versions. 20261215053552_day_summary_values_null_safe.sql is new: it is the null-safe fix that was applied right after the day_summary trigger, taken from the function as it is in the database. The shrink guard and its fix, and the two day_slim_flags migrations, stay merged in one file each, with a header that says so. References in docs and code comments were updated.

`npm run build` passes (19 routes, TypeScript clean). The production timings of the faster pages (e2e/speed-all.spec.ts) have NOT been measured: the saved test login was invalid when the run started (every page showed the sign-in screen, 0 requests). The likely cause is the app's 15 minute idle sign-out in the browser pane: signOut() ends all sessions of the user, which also kills the saved test session. Close the pane tab (or sign out of it) before a test run, then run `npm run e2e:login` again.

### Production build timings (16 Dec 2026)

Measured with `e2e/speed-all.spec.ts` against `npm run start`, cold browser, one run (time until the page is drawn):

| Page | Seconds | Requests | MB | Failed |
|---|---|---|---|---|
| / | 3.8 | 37 | 9.6 | 0 |
| /sales | 8.1 | 51 | 19.0 | 0 |
| /sales/by-channel | 7.3 | 51 | 17.1 | 0 |
| /sales/by-outlet | 4.4 | 51 | 12.5 | 0 |
| /pnl | 44.2 | 61 | 18.5 | 8 |
| /variance | 8.5 | 51 | 13.6 | 0 |
| /variance/anomalies | 4.0 | 33 | 9.7 | 0 |
| /outlets | 12.0 | 51 | 32.9 | 0 |
| /discipline | 6.7 | 55 | 13.5 | 0 |
| /upload | 6.5 | 91 | 14.3 | 0 |
| /labor | 0.5 | 30 | 6.9 | 0 |

/pnl was slow in this run because 8 requests failed and were asked again (44 s). The same page took 6 to 8 s on the dev server with 0 failed requests, so this looks like a Supabase Free plan hiccup. It should be re-measured; if the failures repeat, the cause needs investigating.

P&L re-measured on the production build, three cold runs: 7.4 s, 5.0 s and 3.2 s, 51 requests, 12 to 18 MB, 0 failed requests. The 44 s run earlier was a one-off (8 failed requests), not a fault of the page. `e2e/speed-all.spec.ts` now accepts SPEED_PAGES (for example `SPEED_PAGES="pnl,pnl,pnl"`) to measure only chosen pages.
