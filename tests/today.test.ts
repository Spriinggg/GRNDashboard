import { test } from "node:test";
import assert from "node:assert/strict";
import { addDaysIso, firstOfMonthIso, latestDay, previousMonthIso, todayIso } from "../src/lib/today.ts";

test("todayIso uses the local calendar date, not UTC", () => {
  assert.equal(todayIso(new Date(2026, 11, 4, 0, 5)), "2026-12-04");
  assert.equal(todayIso(new Date(2026, 11, 4, 23, 59)), "2026-12-04");
  assert.equal(todayIso(new Date(2026, 0, 9)), "2026-01-09");
});

test("latestDay gives the month and day of today inside the data year", () => {
  assert.deepEqual(latestDay(2026, new Date(2026, 11, 4)), { m: 11, d: 4 });
  assert.deepEqual(latestDay(2026, new Date(2026, 2, 31)), { m: 2, d: 31 });
});

test("latestDay is clamped when today is outside the data year", () => {
  assert.deepEqual(latestDay(2026, new Date(2027, 0, 5)), { m: 11, d: 31 });
  assert.deepEqual(latestDay(2026, new Date(2025, 5, 5)), { m: 0, d: 1 });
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
