import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_COLUMN_FILTERS, distinct, matchesColumns, matchesSearch, searchText } from "../src/lib/upload-filter.ts";
import type { UploadRow } from "../src/lib/upload-filter.ts";

const row = (o: Partial<UploadRow> = {}): UploadRow => ({
  outlet: "Ampang",
  date: "26/11/2026",
  dateText: "26 Nov 2026",
  sales: true,
  chLabels: ["Grab", "Shopee"],
  count: true,
  movement: false,
  grn: true,
  items: 25,
  by: "Haziq",
  atText: "27 Nov, 09:15",
  files: ["StockCount_RawMat_SC_RM_26_0018732.xlsx"],
  ...o,
});

test("no column filter lets every row through", () => {
  assert.equal(matchesColumns(row(), NO_COLUMN_FILTERS), true);
});

test("outlet and uploaded-by filters match exactly", () => {
  assert.equal(matchesColumns(row(), { ...NO_COLUMN_FILTERS, outlet: "Ampang" }), true);
  assert.equal(matchesColumns(row(), { ...NO_COLUMN_FILTERS, outlet: "Citta Mall" }), false);
  assert.equal(matchesColumns(row(), { ...NO_COLUMN_FILTERS, by: "Haziq" }), true);
  assert.equal(matchesColumns(row(), { ...NO_COLUMN_FILTERS, by: "Aina" }), false);
});

test("a row with no uploader matches the 'Not recorded' choice only", () => {
  const r = row({ by: "" });
  assert.equal(matchesColumns(r, { ...NO_COLUMN_FILTERS, by: "__none__" }), true);
  assert.equal(matchesColumns(row(), { ...NO_COLUMN_FILTERS, by: "__none__" }), false);
});

test("yes / no filters work on each file column", () => {
  assert.equal(matchesColumns(row(), { ...NO_COLUMN_FILTERS, movement: "no" }), true);
  assert.equal(matchesColumns(row(), { ...NO_COLUMN_FILTERS, movement: "yes" }), false);
  assert.equal(matchesColumns(row(), { ...NO_COLUMN_FILTERS, sales: "yes", count: "yes", grn: "yes" }), true);
  assert.equal(matchesColumns(row({ grn: false }), { ...NO_COLUMN_FILTERS, grn: "yes" }), false);
});

test("filters combine (all must hold)", () => {
  const f = { ...NO_COLUMN_FILTERS, outlet: "Ampang", by: "Haziq", movement: "no" as const };
  assert.equal(matchesColumns(row(), f), true);
  assert.equal(matchesColumns(row({ by: "Aina" }), f), false);
});

test("search finds text in every column of the table", () => {
  assert.equal(matchesSearch(row(), "ampang"), true); // outlet
  assert.equal(matchesSearch(row(), "26/11/2026"), true); // date as typed in the files
  assert.equal(matchesSearch(row(), "26 nov"), true); // date as shown
  assert.equal(matchesSearch(row(), "haziq"), true); // uploaded by
  assert.equal(matchesSearch(row(), "27 nov"), true); // uploaded at
  assert.equal(matchesSearch(row(), "shopee"), true); // channel
  assert.equal(matchesSearch(row(), "0018732"), true); // file name
  assert.equal(matchesSearch(row(), "25"), true); // items
  assert.equal(matchesSearch(row(), "citta"), false);
});

test("search understands the loaded / missing words of the file columns", () => {
  assert.equal(matchesSearch(row(), "movement missing"), true);
  assert.equal(matchesSearch(row(), "pos loaded"), true);
  assert.equal(matchesSearch(row(), "movement loaded"), false);
});

test("every word of the search must be found, in any order", () => {
  assert.equal(matchesSearch(row(), "haziq ampang"), true);
  assert.equal(matchesSearch(row(), "haziq citta"), false);
  assert.equal(matchesSearch(row(), "   "), true);
  assert.equal(matchesSearch(row(), ""), true);
});

test("search is case-insensitive", () => {
  assert.equal(matchesSearch(row(), "AMPANG"), true);
  assert.ok(searchText(row()).includes("haziq"));
});

test("distinct lists each value once with its count, sorted, skipping blanks", () => {
  const rows = [row({ by: "Haziq" }), row({ by: "Aina" }), row({ by: "Haziq" }), row({ by: "" })];
  assert.deepEqual(distinct(rows, (r) => r.by), [
    { value: "Aina", count: 1 },
    { value: "Haziq", count: 2 },
  ]);
});

test("a date such as '25 nov' is looked for as a date, not as the number 25 plus the word nov", () => {
  const r = row(); // 25 items, day 26 Nov, uploaded 27 Nov
  assert.equal(matchesSearch(r, "25 nov"), false);
  assert.equal(matchesSearch(r, "26 nov"), true);
  assert.equal(matchesSearch(r, "26 nov 2026"), true);
  assert.equal(matchesSearch(r, "ampang 26 november"), true);
  assert.equal(matchesSearch(r, "27 nov haziq"), true);
});
