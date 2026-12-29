import { test } from "node:test";
import assert from "node:assert/strict";
import { addDaysIso, firstOfMonthIso, isoOfDay, latestDay, monthAxisTitle, monthIndex, monthLabel, monthTicks, previousMonthIso, todayIso } from "../src/lib/today.ts";

test("todayIso uses the local calendar date, not UTC", () => {
  assert.equal(todayIso(new Date(2026, 11, 4, 0, 5)), "2026-12-04");
  assert.equal(todayIso(new Date(2026, 11, 4, 23, 59)), "2026-12-04");
  assert.equal(todayIso(new Date(2026, 0, 9)), "2026-01-09");
});

test("latestDay gives the month and day of today, and keeps counting after December 2026", () => {
  assert.deepEqual(latestDay(new Date(2026, 11, 4)), { m: 11, d: 4 });
  assert.deepEqual(latestDay(new Date(2027, 0, 5)), { m: 12, d: 5 });
  assert.deepEqual(latestDay(new Date(2028, 1, 29)), { m: 25, d: 29 });
  assert.deepEqual(latestDay(new Date(2025, 5, 5)), { m: 0, d: 1 }, "before the data starts");
});

test("a month number turns into its own year and back", () => {
  assert.equal(monthIndex(2027, 0), 12);
  assert.equal(monthLabel(11), "Dec 2026");
  assert.equal(monthLabel(12), "Jan 2027");
  assert.equal(isoOfDay(11, 31), "2026-12-31");
  assert.equal(isoOfDay(12, 1), "2027-01-01");
});

test("month charts name the year only when the months cross into another", () => {
  assert.deepEqual(monthTicks([9, 10, 11]), ["Oct", "Nov", "Dec"]);
  assert.deepEqual(monthTicks([10, 11, 12]), ["Nov 26", "Dec 26", "Jan 27"]);
  assert.equal(monthAxisTitle(0, 11), "Month, 2026");
  assert.equal(monthAxisTitle(1, 12), "Month, Feb 2026 to Jan 2027");
});

test("addDaysIso crosses month and year ends", () => {
  assert.equal(addDaysIso("2026-12-04", -6), "2026-11-28");
  assert.equal(addDaysIso("2026-01-02", -3), "2025-12-30");
  assert.equal(addDaysIso("2026-12-31", 1), "2027-01-01");
});

test("firstOfMonthIso and previousMonthIso", () => {
  assert.equal(firstOfMonthIso("2026-12-04"), "2026-12-01");
  assert.deepEqual(previousMonthIso("2026-12-04"), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(previousMonthIso("2026-03-10"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(previousMonthIso("2026-01-10"), { from: "2025-12-01", to: "2025-12-31" });
});
