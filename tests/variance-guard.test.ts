import { test } from "node:test";
import assert from "node:assert/strict";
import { EXTREME_RM, addExtreme, emptyExtreme, isExtreme } from "../src/lib/variance-guard.ts";

test("a line is extreme from RM 1,000 in either direction", () => {
  assert.equal(EXTREME_RM, 1000);
  assert.equal(isExtreme(-999.99), false);
  assert.equal(isExtreme(-1000), true);
  assert.equal(isExtreme(5870.2), true);
  assert.equal(isExtreme(0), false);
  assert.equal(isExtreme(-250, 200), true); // another limit can be given
});

test("the extreme tally separates short from over and keeps the largest few", () => {
  const e = emptyExtreme();
  addExtreme(e, { outlet: "Citta Mall", ok: "CITTAMALL", item: "Babas Chili Powder", code: "USRW00015", iso: "2026-11-18", rm: 5870.2 });
  addExtreme(e, { outlet: "Citta Mall", ok: "CITTAMALL", item: "Babas Chili Powder", code: "USRW00015", iso: "2026-11-20", rm: -5849.92 });
  addExtreme(e, { outlet: "Ampang", ok: "AMPANG", item: "Spring Onion", code: "USRW00164", iso: "2026-11-02", rm: -1200 });
  assert.equal(e.lines, 3);
  assert.equal(Math.round(e.short), 7050);
  assert.equal(Math.round(e.over), 5870);
  assert.equal(Math.round(e.net), -1180);
  assert.deepEqual(e.top.map((t) => t.item), ["Babas Chili Powder", "Babas Chili Powder", "Spring Onion"]);
  assert.equal(e.top[0].rm, 5870.2);
});

test("the top list holds at most five lines", () => {
  const e = emptyExtreme();
  for (let i = 1; i <= 8; i++) addExtreme(e, { outlet: "A", ok: "A", item: `I${i}`, code: `C${i}`, iso: "2026-11-01", rm: -1000 * i });
  assert.equal(e.lines, 8);
  assert.equal(e.top.length, 5);
  assert.equal(e.top[0].item, "I8");
  assert.equal(e.all.length, 8); // the full list is kept for drilling down
});
