import { test } from "node:test";
import assert from "node:assert/strict";
import { FULL_DAY, hourIn, isFullDay, makeRange, timeText } from "../src/lib/time-range.ts";

test("the whole day is the default and takes in every hour", () => {
  assert.equal(isFullDay(FULL_DAY), true);
  for (let h = 0; h < 24; h++) assert.equal(hourIn(h, FULL_DAY), true);
});

test("a range takes in the hours from its start up to, but not including, its end", () => {
  const r = makeRange(8, 12);
  assert.deepEqual([7, 8, 11, 12].map((h) => hourIn(h, r)), [false, true, true, false]);
  assert.equal(isFullDay(r), false);
});

test("an end that is not after the start is moved to one hour after it", () => {
  assert.deepEqual(makeRange(10, 10), { from: 10, to: 11 });
  assert.deepEqual(makeRange(14, 9), { from: 14, to: 15 });
  assert.deepEqual(makeRange(23, 23), { from: 23, to: 24 });
});

test("hours outside 0 to 24 are held inside it", () => {
  assert.deepEqual(makeRange(-3, 40), { from: 0, to: 24 });
});

test("the range is written in 24-hour time", () => {
  assert.equal(timeText(makeRange(8, 12)), "08:00 to 12:00");
  assert.equal(timeText(makeRange(22, 24)), "22:00 to 24:00");
  assert.equal(timeText(FULL_DAY), "All day");
});
