// The sales pages on 5 January 2027. The clock is moved before the modules load, because they work out today once when they start.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { Store } from "../src/lib/types.ts";

mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 5, 9) });
const ov = await import("../src/lib/overview-mock.ts");
const { realDayTotal, setRealSales } = await import("../src/lib/real-sales.ts");
const { channelDaysIn, channelTrend } = await import("../src/lib/channel-mock.ts");
const { MTD_SPAN, buildOverview, previousSpan, spanToRanges, spanToRangesDow } = await import("../src/lib/dashboard-data.ts");

const O = ov.OUTLETS[0].name;
const day = (date: string, net: number) => ({ ok: O.toUpperCase(), outlet: O, date, sales: { net } });
setRealSales({ a: day("05/01/2026", 100), b: day("31/12/2026", 300), c: day("01/01/2027", 500), d: day("05/01/2027", 700), e: day("31/12/2025", 9) } as unknown as Store);
const row = (key: string) => ov.networkRows("all", key, "sales").find((r) => r.key === O)!;

test("sales of 2027 are kept, apart from the same day of 2026", () => {
  assert.equal(realDayTotal(O, 0, 5), 100);
  assert.equal(realDayTotal(O, 12, 5), 700);
  assert.equal(realDayTotal(O, -1, 31), null, "days before the data starts are left out");
});

test("today, month to date and year to date are in 2027", () => {
  assert.equal(ov.LATEST_ISO, "2027-01-05");
  assert.equal(row("today").value, 700);
  assert.equal(row("mtd").value, 1200);
  assert.equal(row("ytd").value, 1200, "year to date starts again in January");
  assert.equal(ov.periodOf("mtd").prevLabel, "same days in Dec");
  assert.deepEqual(MTD_SPAN, { from: "2027-01-01", to: "2027-01-05" });
});

test("the finished months are the last twelve, and December 2026 comes first", () => {
  const months = ov.PERIODS.filter((p) => /^m\d/.test(p.key));
  assert.equal(months.length, 12);
  assert.equal(months[0].label, "Dec 2026");
  assert.equal(months[11].label, "Jan 2026");
  assert.equal(row(months[0].key).value, 300);
});

test("dates picked over the new year give both months, and compare with the days before", () => {
  const span = { from: "2026-12-30", to: "2027-01-02" };
  assert.deepEqual(ov.rangesOfSpan(span), [[11, 30, 31], [12, 1, 2]]);
  assert.deepEqual(spanToRanges(span), [[11, 30, 31], [12, 1, 2]]);
  assert.deepEqual(ov.spanOfRanges(ov.rangesOfSpan(span)), span);
  assert.equal(row(ov.customKey(span)).value, 800);
  assert.deepEqual(previousSpan({ from: "2027-01-01", to: "2027-01-05" }), { from: "2026-12-27", to: "2026-12-31" });
  // 2 and 3 January 2027 are a Saturday and a Sunday.
  assert.deepEqual(spanToRangesDow({ from: "2027-01-01", to: "2027-01-05" }, "weekend"), [[12, 2, 2], [12, 3, 3]]);
});

test("month charts show the last twelve months with their years", () => {
  const t = ov.trendRows([O], "sales");
  assert.equal(t.length, 12);
  assert.equal(t[0].label, "Feb 26");
  assert.equal(t[11].label, "Jan 27");
  assert.equal(t[11].total, 240, "1,200 over the 5 days so far");
  assert.equal(new Set(channelTrend([O], "sales").map((p) => p.label)).size, 12);
  assert.equal(channelTrend([O], "sales", "total").at(-1)!.walkin, 1200);
  assert.deepEqual(channelDaysIn([O], [[11, 31, 31], [12, 1, 1]], "sales").map((p) => [p.label, p.sub, p.walkin]), [["31 Dec", "Thu", 300], ["1 Jan", "Fri", 500]]);
});

test("the Dashboard adds up the days on both sides of the new year", () => {
  const all = ov.OUTLETS.map((_, i) => i);
  assert.equal(buildOverview({ from: "2026-12-31", to: "2027-01-01" }, all).sales.net, 800);
});
