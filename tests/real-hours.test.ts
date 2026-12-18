import assert from "node:assert/strict";
import { test } from "node:test";
import { hasRealHours, realHours, realHoursBy, setRealSales } from "../src/lib/real-sales.ts";
import type { Store } from "../src/lib/types.ts";

const amounts = { netSales: "100" };
const day = (platforms: Record<string, unknown>) => ({ ok: "AMPANG", outlet: "Ampang", date: "25/11/2026", platforms }) as unknown;

test("hours are kept for each platform and added together for the older reader", () => {
  const store = {
    "AMPANG|25/11/2026": day({
      grab: { records: 3, amounts, hours: { "12": { records: 1, netSales: "40.5" }, "19": { records: 2, netSales: "60" } } },
      panda: { records: 1, amounts, hours: { "19": { records: 1, netSales: "25" } } },
      shopee: { records: 1, amounts }, // no order times in this file
    }),
  } as unknown as Store;
  setRealSales(store);

  const by = realHoursBy("Ampang", 10, 25); // month is 0-based, so 10 is November
  assert.ok(by);
  assert.equal(by.grab?.[12], 40.5);
  assert.equal(by.grab?.[19], 60);
  assert.equal(by.panda?.[19], 25);
  assert.equal(by.shopee, undefined, "a platform with no order times has no hours");

  const merged = realHours("Ampang", 10, 25);
  assert.ok(merged);
  assert.equal(merged[19], 85, "the merged hours add the platforms");
  assert.equal(merged[12], 40.5);
  assert.equal(hasRealHours(), true);
});

test("the app's hours are kept for the Channel mix but left out of the merged hours", () => {
  const store = {
    "AMPANG|25/11/2026": day({
      grab: { records: 1, amounts, hours: { "19": { records: 1, netSales: "25" } } },
      apps: { records: 2, amounts, hours: { "19": { records: 2, netSales: "70" }, "8": { records: 1, netSales: "10" } } },
    }),
  } as unknown as Store;
  setRealSales(store);
  const by = realHoursBy("Ampang", 10, 25);
  assert.ok(by);
  assert.equal(by.app?.[19], 70);
  assert.equal(by.app?.[8], 10);
  const merged = realHours("Ampang", 10, 25);
  assert.ok(merged);
  assert.equal(merged[19], 25, "the merged hours do not include the app");
  assert.equal(merged[8], 0);
});

test("a day with only app hours gives no merged hours", () => {
  const store = { "AMPANG|25/11/2026": day({ apps: { records: 1, amounts, hours: { "9": { records: 1, netSales: "5" } } } }) } as unknown as Store;
  setRealSales(store);
  assert.ok(realHoursBy("Ampang", 10, 25));
  assert.equal(realHours("Ampang", 10, 25), null);
});

test("a day with no order times has no hours, and nothing is held when no day has any", () => {
  const store = { "AMPANG|25/11/2026": day({ grab: { records: 1, amounts } }) } as unknown as Store;
  setRealSales(store);
  assert.equal(realHoursBy("Ampang", 10, 25), null);
  assert.equal(realHours("Ampang", 10, 25), null);
  assert.equal(hasRealHours(), false);
});
