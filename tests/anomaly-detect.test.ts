import { test } from "node:test";
import assert from "node:assert/strict";
import { LARGE_RM, detectAnomalies, reasonLabel } from "../src/lib/anomaly-detect.ts";
import type { CountLine } from "../src/lib/anomaly-detect.ts";

const L = (o: Partial<CountLine> = {}): CountLine => ({ outlet: "Citta Mall", ok: "CITTAMALL", item: "Spring Onion", code: "USRW00164", uom: "KG", iso: "2026-08-30", sys: 0, phys: 0, varq: 0, rm: 0, ...o });

test("a normal count is not flagged", () => {
  assert.deepEqual(detectAnomalies([L({ sys: 10, phys: 9.5, varq: -0.5, rm: -4.5 })]), []);
});

test("a count worth RM 1,000 or more in one day is flagged as large, either way", () => {
  assert.equal(LARGE_RM, 1000);
  const a = detectAnomalies([L({ sys: 0, phys: 7330, varq: 7330, rm: 65970 })]);
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].reasons, ["large"]);
  assert.equal(detectAnomalies([L({ rm: -999.99 })]).length, 0);
  assert.equal(detectAnomalies([L({ rm: -1000 })]).length, 1);
});

test("a quantity 100 times off the other side is flagged even when it is cheap", () => {
  const a = detectAnomalies([L({ item: "Corn Semolina", code: "C1", sys: 0.226, phys: 226, varq: 225.774, rm: 120 })]);
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].reasons, ["ratio"]);
  // a tiny value is not worth a flag
  assert.equal(detectAnomalies([L({ sys: 0.01, phys: 5, varq: 4.99, rm: 3 })]).length, 0);
  // a count of zero is not a ratio
  assert.equal(detectAnomalies([L({ sys: 0, phys: 500, varq: 500, rm: 60 })]).length, 0);
});

test("a count that is undone by the opposite count soon after is flagged as a reversal", () => {
  const a = detectAnomalies([
    L({ code: "CP", item: "Babas Chili Powder", iso: "2026-11-18", sys: 0.2, phys: 226, varq: 225.8, rm: 250 }),
    L({ code: "CP", item: "Babas Chili Powder", iso: "2026-11-20", sys: 226, phys: 1, varq: -225, rm: -249 }),
  ]);
  assert.equal(a.length, 2);
  assert.ok(a.every((x) => x.reasons.includes("reversal")));
});

test("opposite counts far apart in time or in size are not a reversal", () => {
  const far = detectAnomalies([L({ code: "X", iso: "2026-01-01", rm: 500 }), L({ code: "X", iso: "2026-03-01", rm: -500 })]);
  assert.equal(far.length, 0);
  const sizes = detectAnomalies([L({ code: "X", iso: "2026-01-01", rm: 500 }), L({ code: "X", iso: "2026-01-03", rm: -300 })]);
  assert.equal(sizes.length, 0);
  const small = detectAnomalies([L({ code: "X", iso: "2026-01-01", rm: 100 }), L({ code: "X", iso: "2026-01-03", rm: -100 })]);
  assert.equal(small.length, 0);
});

test("a reversal needs the same outlet and the same item", () => {
  const other = detectAnomalies([L({ code: "X", ok: "A", iso: "2026-01-01", rm: 500 }), L({ code: "X", ok: "B", iso: "2026-01-02", rm: -500 })]);
  assert.equal(other.length, 0);
});

test("a count can carry several reasons and the list is largest first", () => {
  const a = detectAnomalies([
    L({ code: "S", iso: "2026-08-30", sys: 0.5, phys: 7330, varq: 7329, rm: 65970 }),
    L({ code: "S", iso: "2026-09-02", sys: 7330, phys: 0.5, varq: -7329, rm: -65970 }),
    L({ code: "M", iso: "2026-08-30", sys: 5, phys: 1, varq: -4, rm: -1200 }),
  ]);
  assert.equal(a.length, 3);
  assert.deepEqual(a[0].reasons.sort(), ["large", "ratio", "reversal"]);
  assert.equal(Math.abs(a[0].rm), 65970);
  assert.ok(Math.abs(a[2].rm) <= Math.abs(a[1].rm));
});

test("each reason has a plain label", () => {
  assert.match(reasonLabel("large"), /1,000/);
  assert.match(reasonLabel("ratio"), /100/);
  assert.match(reasonLabel("reversal"), /undone|reverse/i);
});
