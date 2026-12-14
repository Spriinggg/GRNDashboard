# Item sales on real data: the short plan

Updated 14 December 2026. The full technical detail is in `ITEM_SALES_PLAN_TECHNICAL.md`.

## 1. What this is

The **Item sales** page (`/sales/items`) shows what sells, item by item, and what customers buy together. Today it is switched off ("Not implemented yet"), because its numbers came from an old file that nobody can rebuild.

The goal: the page shows numbers that come from the real POS receipt files, uploaded in the app, so they can be updated every month.

## 2. How it will work

1. Someone uploads the Zeoniq **Sales Details Report** files on the Upload data page.
2. The app reads every receipt line (which item, how many, how much).
3. The totals are saved in Supabase.
4. The Item sales page reads the saved totals.

The Upload data table also gets a new column, **Item sales**, that shows which outlets and days have item data.

## 3. Where we are

| Step | What | Status |
|---|---|---|
| 1 | Read the receipt files and check the numbers | **Done** |
| 2 | Prepare the database (new tables only) | **Done on 14 December 2026** (new tables only, empty except the menu list) |
| 3 | Upload one month (November) through the app | Not started |
| 4 | Load the other months, one at a time | Not started |
| 5 | Switch the Item sales page to the real data | Not started |
| 6 | Other channels (App, Grab, Shopee, foodpanda) | Later |

The database now has the new, empty tables and the menu list (639 items). No sales data has been loaded yet. Nothing in the existing tables was touched, and none will be.

## 4. What step 1 found

We read all **604 receipt files** (about 6 million lines and 1.1 million bills).

- **The numbers add up.** Every file matches its own Grand Total.
- **We can rebuild the old file.** The old numbers followed rules nobody had written down. We found them: it leaves out packaging, the free crust option lines and the Manhattan Fish Market outlets, and it counts one dish once even when the receipts spell it in several ways. With these rules, **600 of the 639 items** match the old file.
- **What customers buy together:** we found the old rule too (a bill counts an item if the item is on it at all, free parts of a combo included). The biggest items match the old file exactly.
- **Two surprises:** January files have a different layout (the app now reads both), and 421 bills are split across two files (the app counts them once).

## 5. Decided, and what we still need from you

- **Decided:** Item sales covers the **46 HQ outlets**, like every other page. The numbers will be lower than the old Item sales page, which showed 64 outlets. The page will say which outlets it covers.


1. ~~Review the database setup~~ Done: it was run once and checked (see the technical plan, section 9). It only added new tables.
2. **About 39 items still differ from the old file** (the Fish and Chip items, Mushroom Soup, four drinks and some small items). Keep the old numbers as they are, or clean them?
3. **Can the Zeoniq export include the "Sales Mode" column?** It tells us if delivery orders are already inside the POS receipts. Until we know, the "All channels" view shows a warning.
4. **Rename the existing "Items" column** on Upload data (for example "Counted") now that "Item sales" sits next to it? Small, cosmetic.

## 6. Main risks and how they are handled

| Risk | How it is handled |
|---|---|
| The same file uploaded twice counts twice | Every file is remembered by a fingerprint and is added only once |
| An upload stops halfway | Each day is saved in one piece; the file counts as done only at the end |
| Wrong numbers that look right | Every file must match its Grand Total; each day is later compared with the POS sales of that day |
| The database gets too big (Free plan limit 500 MB, now 248 MB) | Small tables only; we stop at 330 MB |
| Strangers reading sales data | Only signed-in users can read; only admins can delete; checked as anonymous before going live |

## 7. If something goes wrong

Everything added is new, so it can be removed completely with a few "drop" commands (written at the top of the database file). The page keeps the old file as a fallback until the new numbers have run well for a few weeks.
