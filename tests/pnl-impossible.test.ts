import { test } from "node:test";
import assert from "node:assert/strict";
import { IMPOSSIBLE_RM, impossibleFoodDays } from "../src/lib/pnl-real.ts";
import { spanFromQuery, spanQuery } from "../src/lib/date-span.ts";
import type { Store } from "../src/lib/types.ts";

// A day with a ready-made food figure (the "sum" the day carries), so no items or movement are needed.
const day = (outlet: string, date: string, actual: number, sales = 3000) =>
  ({ ok: outlet.toUpperCase().replace(/ /g, ""), outlet, date, items: null, counts: {}, sales: null, mv: null, sample: false, sum: { sales, ideal: 500, actual } }) as unknown as Store[string];

const store: Store = {
  "A|12/04/2026": day("Batu Pahat Mall", "12/04/2026", -2_321_897, 2802),
  "B|07/04/2026": day("Puchong Jaya", "07/04/2026", -504_645, 1645),
  "C|08/04/2026": day("Puchong Jaya", "08/04/2026", -1500),
  "D|09/04/2026": day("Puchong Jaya", "09/04/2026", -200), // negative but small: not impossible
  "E|10/04/2026": day("Ampang", "10/04/2026", 900), // a normal day
  "F|05/05/2026": day("Ampang", "05/05/2026", -90_000), // another month
};
const april = { from: "2026-04-01", to: "2026-04-30" };

test("days of food used below minus RM 1,000 are impossible; small negatives and normal days are not", () => {
  const r = impossibleFoodDays(store, april, null);
  assert.equal(IMPOSSIBLE_RM, 1000);
  assert.equal(r.days, 3);
  assert.equal(r.outlets, 2);
  assert.equal(r.sum, -2_321_897 - 504_645 - 1500);
});

test("the worst days come first, with their outlet, date and that day's sales", () => {
  const r = impossibleFoodDays(store, april, null, "all", 2);
  assert.deepEqual(r.worst.map((w) => [w.outlet, w.iso, w.actual, w.sales]), [
    ["Batu Pahat Mall", "2026-04-12", -2_321_897, 2802],
    ["Puchong Jaya", "2026-04-07", -504_645, 1645],
  ]);
});

test("only the chosen outlets are counted, and a day outside the dates is left out", () => {
  const r = impossibleFoodDays(store, april, new Set(["PUCHONGJAYA"]));
  assert.equal(r.days, 2);
  assert.equal(impossibleFoodDays(store, { from: "2026-05-01", to: "2026-05-31" }, null).days, 1);
});

test("dates in a link are read only when both are valid and in order", () => {
  assert.deepEqual(spanFromQuery("?from=2026-04-01&to=2026-04-30"), april);
  assert.equal(spanFromQuery("?from=2026-04-30&to=2026-04-01"), null);
  assert.equal(spanFromQuery("?from=2026-04-01"), null);
  assert.equal(spanFromQuery("?from=abc&to=def"), null);
  assert.equal(spanFromQuery(""), null);
  assert.equal(spanQuery(april), "?from=2026-04-01&to=2026-04-30");
  assert.equal(spanQuery({ from: "", to: "" }), "");
});
