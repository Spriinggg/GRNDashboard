import { test } from "node:test";
import assert from "node:assert/strict";
import { dayBars, median, timeline } from "../src/lib/anomaly.ts";
import type { FlaggedLine } from "../src/lib/anomaly.ts";

const line = (o: Partial<FlaggedLine> = {}): FlaggedLine => ({ outlet: "Citta Mall", ok: "CITTAMALL", item: "Spring Onion", code: "USRW00164", iso: "2026-08-30", rm: 65970, ...o });

test("a day's bar splits normal short from the counts that were left out", () => {
  const days = ["2026-08-29", "2026-08-30", "2026-08-31"];
  // two items (cells), one value for each day; null = not counted that day
  const cells = [
    [-10, -20, null],
    [5, -30, -4],
  ];
  const bars = dayBars(days, cells, [line({ rm: 65970 }), line({ rm: -1200, item: "Mozzarella", code: "USRW00009" })]);
  assert.equal(bars.length, 3);
  assert.deepEqual(bars[0], { iso: "2026-08-29", normal: 10, flagged: 0, flaggedShort: 0, flaggedOver: 0, lines: 0 });
  assert.equal(bars[1].normal, 50); // 20 + 30 short, the +5 on another day is not short
  assert.equal(bars[1].flagged, 65970 + 1200);
  assert.equal(bars[1].flaggedShort, 1200);
  assert.equal(bars[1].flaggedOver, 65970);
  assert.equal(bars[1].lines, 2);
  assert.equal(bars[2].normal, 4);
});

test("a flagged line on a day that is not in the list is ignored", () => {
  const bars = dayBars(["2026-08-29"], [[-1]], [line({ iso: "2026-09-15" })]);
  assert.equal(bars[0].flagged, 0);
});

test("median of numbers", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), 0);
});

const days = [
  { iso: "2026-08-23", items: [{ code: "USRW00164", sys: 0, phys: 7330 }, { code: "A", sys: 1, phys: 1 }] },
  { iso: "2026-08-26", items: [{ code: "USRW00164", sys: 0, phys: 7.33 }] },
  { iso: "2026-08-27", items: [{ code: "USRW00164", sys: 7.33, phys: 0 }] },
  { iso: "2026-08-28", items: null },
  { iso: "2026-08-30", items: [{ code: "USRW00164", sys: 0, phys: 7330 }] },
  { iso: "2026-09-02", items: [{ code: "USRW00164", sys: 7330, phys: 0 }] },
  { iso: "2026-10-20", items: [{ code: "USRW00164", sys: 1, phys: 1 }] },
];

test("the timeline of one item lists its counted days in date order", () => {
  const t = timeline(days, "USRW00164");
  assert.deepEqual(t.map((p) => p.iso), ["2026-08-23", "2026-08-26", "2026-08-27", "2026-08-30", "2026-09-02", "2026-10-20"]);
  assert.deepEqual(t[0], { iso: "2026-08-23", sys: 0, phys: 7330 });
});

test("the timeline can be limited to some days around a date", () => {
  const t = timeline(days, "USRW00164", { around: "2026-08-30", spanDays: 5 });
  assert.deepEqual(t.map((p) => p.iso), ["2026-08-26", "2026-08-27", "2026-08-30", "2026-09-02"]);
});

test("an item that was never counted gives an empty timeline", () => {
  assert.deepEqual(timeline(days, "NOPE"), []);
});
