import { test } from "node:test";
import assert from "node:assert/strict";
import { byPeriod, chooseUnit, groupTop, periodKey, periodLabel, summarize } from "../src/lib/anomaly-stats.ts";

const a = (o: Partial<{ ok: string; outlet: string; code: string; item: string; iso: string; rm: number; reasons: string[] }> = {}) => ({ ok: "CITTAMALL", outlet: "Citta Mall", code: "S", item: "Spring Onion", iso: "2026-08-30", rm: 100, reasons: ["large"], ...o });

test("summarize counts, short, over, outlets and items", () => {
  const s = summarize([a({ rm: 65970 }), a({ rm: -65970, iso: "2026-09-02" }), a({ ok: "AMPANG", outlet: "Ampang", code: "M", rm: -1200 })]);
  assert.equal(s.count, 3);
  assert.equal(s.over, 65970);
  assert.equal(s.short, 65970 + 1200);
  assert.equal(s.net, -1200);
  assert.equal(s.outlets, 2);
  assert.equal(s.items, 2);
});

test("summarize of nothing is all zero", () => {
  assert.deepEqual(summarize([]), { count: 0, short: 0, over: 0, net: 0, outlets: 0, items: 0 });
});

test("groupTop sums the size of each group and sorts the largest first", () => {
  const g = groupTop([a({ rm: 500 }), a({ rm: -700 }), a({ ok: "AMPANG", outlet: "Ampang", rm: -1200 })], (x) => x.ok, (x) => x.outlet);
  assert.deepEqual(g.map((x) => [x.key, x.label, x.count, x.size]), [["AMPANG", "Ampang", 1, 1200], ["CITTAMALL", "Citta Mall", 2, 1200]]);
  assert.equal(g[1].short, 700);
  assert.equal(g[1].over, 500);
});

test("groupTop keeps only the largest n", () => {
  const rows = Array.from({ length: 12 }, (_, i) => a({ code: `C${i}`, item: `I${i}`, rm: -(i + 1) * 100 }));
  const g = groupTop(rows, (x) => x.code, (x) => x.item, 10);
  assert.equal(g.length, 10);
  assert.equal(g[0].label, "I11");
});

test("periodKey gives the day, the Monday of the week, or the month", () => {
  assert.equal(periodKey("2026-12-04", "day"), "2026-12-04");
  assert.equal(periodKey("2026-12-04", "week"), "2026-11-30"); // 4 Dec 2026 is a Friday
  assert.equal(periodKey("2026-12-06", "week"), "2026-11-30"); // Sunday belongs to the week before
  assert.equal(periodKey("2026-12-07", "week"), "2026-12-07");
  assert.equal(periodKey("2026-12-04", "month"), "2026-12");
});

test("chooseUnit picks a unit that keeps the chart readable", () => {
  assert.equal(chooseUnit(7), "day");
  assert.equal(chooseUnit(45), "day");
  assert.equal(chooseUnit(120), "week");
  assert.equal(chooseUnit(330), "month");
});

test("byPeriod adds short and over for each period in date order", () => {
  const rows = [a({ iso: "2026-08-30", rm: 500 }), a({ iso: "2026-09-02", rm: -400 }), a({ iso: "2026-09-03", rm: -100 })];
  const p = byPeriod(rows, "month");
  assert.deepEqual(p.map((x) => [x.key, x.short, x.over, x.count]), [["2026-08", 0, 500, 1], ["2026-09", 500, 0, 2]]);
});

test("periodLabel is short and readable", () => {
  assert.equal(periodLabel("2026-08-30", "day"), "30 Aug");
  assert.equal(periodLabel("2026-08-31", "week"), "Week of 31 Aug");
  assert.equal(periodLabel("2026-08", "month"), "Aug 2026");
});
