import { test } from "node:test";
import assert from "node:assert/strict";
import { hasMv, money, nGrns, nItems } from "../src/lib/calc.ts";
import { realFoodByName } from "../src/lib/pnl-real.ts";
import type { Day } from "../src/lib/types.ts";

const base = { ok: "AMPANG", outlet: "Ampang", date: "25/11/2026", sample: false, counts: {} };

// A short day as day_slim stores it: no items, mv or grns, but the numbers the database worked out from them.
const slim = (o: Partial<Day> = {}): Day => ({ ...base, items: null, mv: null, sales: { net: 2000 } as Day["sales"], _tier: "slim", ...o }) as Day;

test("money() of a short day reads the food figures the database worked out", () => {
  const m = money(slim({ _food: { ok: true, sales: 2000, ideal: 600, actual: 700, grn: 0 } }));
  assert.equal(m.ok, true);
  if (!m.ok) return;
  assert.equal(m.sales, 2000);
  assert.equal(m.ideal, 600);
  assert.equal(m.actual, 700);
  assert.equal(m.variance, 100);
  assert.equal(m.actPct, 35);
  assert.equal(m.idealPct, 30);
});

test("a short day whose food figures are not ok has no money", () => {
  assert.equal(money(slim({ _food: { ok: false, grn: 0 } })).ok, false);
});

test("the Profit & loss figures of a short day are the same as the numbers in _food", () => {
  const day = slim({ _food: { ok: true, sales: 2000, ideal: 600, actual: 700, grn: 123.45 } });
  const got = realFoodByName({ "AMPANG|25/11/2026": day }, { from: "2026-11-01", to: "2026-11-30" }).values().next().value;
  assert.ok(got);
  assert.equal(got.used, 700);
  assert.equal(got.ideal, 600);
  assert.equal(got.grn, 123.45);
  assert.equal(got.days, 1);
});

test("what a day holds is read from the flags on a short day and from the day itself on a full day", () => {
  const s = slim({ _hasMv: true, _nItems: 28, _nGrns: 2 });
  assert.equal(hasMv(s), true);
  assert.equal(nItems(s), 28);
  assert.equal(nGrns(s), 2);
  const full = { ...base, items: [{}, {}] as Day["items"], mv: {} as Day["mv"], grns: [{}] as Day["grns"], sales: null } as Day;
  assert.equal(hasMv(full), true);
  assert.equal(nItems(full), 2);
  assert.equal(nGrns(full), 1);
  assert.equal(hasMv({ ...full, mv: null }), false);
});
