import { test } from "node:test";
import assert from "node:assert/strict";
import { grnCheckRows, isoOf, outletRolls, rollupDaily, statusTip, totalsOf, trendOf } from "../src/lib/grn-check.ts";
import type { DailyRoll } from "../src/lib/grn-check.ts";
import type { Day } from "../src/lib/types.ts";

const mv = (events: Record<string, { in: number; r: string; u?: string }[]>) =>
  Object.fromEntries(Object.entries(events).map(([code, ev]) => [code, { code, name: code, in: 0, outPos: 0, cost: 0, events: ev.map((e) => ({ t: "10:00", out: 0, ...e })) }]));

const day = (o: Partial<Day> = {}): Day =>
  ({
    ok: "AMPANG",
    outlet: "Ampang",
    date: "24/11/2026",
    items: null,
    counts: {},
    sales: null,
    mv: null,
    sample: false,
    grns: [
      {
        no: "GRN/26/0010309",
        storage: "",
        date: "24/11/2026",
        items: [
          { code: "A", desc: "Cheese", qty: 15, uom: "PKT" },
          { code: "B", desc: "Pepperoni", qty: 10, uom: "PKT" },
          { code: "C", desc: "Toast", qty: 7, uom: "PKT" },
          { code: "D", desc: "Oil", qty: 5, uom: "KG" },
        ],
      },
    ],
    ...o,
  }) as Day;

test("a date turns into the form the filters use", () => {
  assert.equal(isoOf("4/3/2026"), "2026-03-04");
  assert.equal(isoOf("nonsense"), "");
});

test("a day with no GRN gives no rows, never a missing one", () => {
  assert.deepEqual(grnCheckRows("X|1", day({ grns: undefined })), []);
  assert.deepEqual(grnCheckRows("X|1", day({ grns: [] })), []);
});

test("without a Stock Movement every item is not checked yet, not missing", () => {
  const rows = grnCheckRows("AMPANG|24/11/2026", day());
  assert.equal(rows.length, 4);
  assert.ok(rows.every((r) => r.status === "nomv" && r.in_qty === null));
  assert.equal(rows[0].date_iso, "2026-11-24");
  assert.equal(rows[0].id, "AMPANG|24/11/2026|GRN/26/0010309|0");
});

test("each item is matched to the movement by GRN number and item code", () => {
  const rows = grnCheckRows(
    "AMPANG|24/11/2026",
    day({
      mv: mv({
        A: [{ in: 15, r: "Received (GRN/26/0010309)", u: "PKT" }],
        B: [{ in: 3, r: "Received (GRN/26/0010309)", u: "PKT" }, { in: 7, r: "Received (GRN/26/0010309)", u: "PKT" }],
        C: [{ in: 8, r: "Received (GRN/26/0010309)", u: "PKT" }],
        // D is only received under another GRN number
        E: [{ in: 5, r: "Received (GRN/26/0099999)", u: "KG" }],
      }),
    }),
  );
  const by = Object.fromEntries(rows.map((r) => [r.code, r]));
  assert.equal(by.A.status, "exact");
  assert.equal(by.B.status, "exact"); // two receipts of the same item add up
  assert.equal(by.B.in_qty, 10);
  assert.equal(by.C.status, "qty"); // same unit, 8 against 7
  assert.equal(by.C.in_qty, 8);
  assert.equal(by.D.status, "miss");
  assert.equal(by.D.in_qty, null);
});

test("a receipt in the movement under a GRN nobody uploaded is shown as movement only, and is not a delivery", () => {
  const rows = grnCheckRows(
    "AMPANG|24/11/2026",
    day({
      mv: mv({
        A: [{ in: 15, r: "Received (GRN/26/0010309)", u: "PKT" }],
        // received under a number that has no uploaded GRN
        Z: [{ in: 4, r: "Received (GRN/26/0077777)", u: "KG" }, { in: 2, r: "Received (GRN/26/0077777)", u: "KG" }],
      }),
    }),
  );
  const only = rows.filter((r) => r.status === "only");
  assert.equal(only.length, 1);
  assert.equal(only[0].grn_no, "GRN/26/0077777");
  assert.equal(only[0].code, "Z");
  assert.equal(only[0].in_qty, 6);
  assert.equal(only[0].qty, 0);
  // It is not a GRN item and not a delivery, so the counts and the DONE flag leave it out.
  const [d] = rollupDaily(rows);
  assert.equal(d.items, 4);
  assert.equal(d.grns, 1);
  assert.equal(d.n_only, 1);
  assert.equal(totalsOf([d]).movementOnly, 1);
});

test("a day with no uploaded GRN can still show a receipt in its movement, but never a delivery", () => {
  const rows = grnCheckRows("X|1", day({ grns: undefined, mv: mv({ Z: [{ in: 4, r: "Received (GRN/26/0077777)", u: "KG" }] }) }));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "only");
  const [d] = rollupDaily(rows);
  assert.equal(d.grns, 0);
  assert.equal(d.items, 0);
  assert.equal(totalsOf([d]).days, 0);
  // With no movement there is nothing to show.
  assert.deepEqual(grnCheckRows("X|1", day({ grns: undefined, mv: null })), []);
});

test("a different unit is its own status, apart from a different quantity", () => {
  const rows = grnCheckRows("X|1", day({ mv: mv({ A: [{ in: 3, r: "(GRN/26/0010309)", u: "BOX" }] }) }));
  assert.equal(rows.find((r) => r.code === "A")?.status, "unit");
});

test("events that are not IN, or carry no GRN number, do not match", () => {
  const rows = grnCheckRows("X|1", day({ mv: mv({ A: [{ in: 0, r: "(GRN/26/0010309)" }, { in: 15, r: "Stock count adjustment" }] }) }));
  assert.equal(rows.find((r) => r.code === "A")?.status, "miss");
});

test("the counts of a day add up", () => {
  const rows = grnCheckRows(
    "AMPANG|24/11/2026",
    day({ mv: mv({ A: [{ in: 15, r: "(GRN/26/0010309)", u: "PKT" }], C: [{ in: 8, r: "(GRN/26/0010309)", u: "PKT" }] }) }),
  );
  const [d] = rollupDaily(rows);
  assert.equal(d.items, 4);
  assert.equal(d.grns, 1);
  assert.deepEqual([d.n_exact, d.n_unit, d.n_qty, d.n_miss, d.n_nomv], [1, 0, 1, 2, 0]);
  const t = totalsOf([d]);
  assert.equal(t.matched, 1);
  assert.equal(t.checked, 4);
});

const roll = (o: Partial<DailyRoll>): DailyRoll => ({ outlet_key: "AMPANG", outlet: "Ampang", date_iso: "2026-11-24", grns: 1, items: 10, n_exact: 8, n_unit: 0, n_qty: 1, n_miss: 1, n_nomv: 0, n_only: 0, ...o });

test("a day with nothing checked has no rate, so the line has a gap and not a false zero", () => {
  const pts = trendOf([roll({}), roll({ date_iso: "2026-11-25", n_exact: 0, n_qty: 0, n_miss: 0, n_nomv: 10 })]);
  assert.equal(pts[0].rate, 80);
  assert.equal(pts[1].rate, null);
  assert.equal(pts[1].unchecked, 10);
});

test("a long range is shown by the week, Sunday to Saturday", () => {
  const days = Array.from({ length: 50 }, (_, i) => roll({ date_iso: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10) }));
  const pts = trendOf(days);
  assert.ok(pts.every((p) => p.weekly));
  assert.ok(pts.length < 12);
  assert.equal(new Date(`${pts[0].iso}T00:00:00Z`).getUTCDay(), 0);
});

test("outlets with the most issues come first", () => {
  const rolls = outletRolls([roll({ outlet_key: "A", outlet: "A", n_qty: 0, n_miss: 1 }), roll({ outlet_key: "B", outlet: "B", n_qty: 3, n_miss: 2 })]);
  assert.deepEqual(rolls.map((r) => r.key), ["B", "A"]);
  assert.equal(rolls[0].issues, 5);
});

test("every status has an explanation that names the GRN, the item and the numbers", () => {
  const base = { grn_no: "GRN/26/1", code: "ABC", qty: 7, uom: "PKT", in_qty: 8, in_uom: "PKT" };
  assert.match(statusTip({ ...base, status: "miss" }), /GRN\/26\/1.*ABC/);
  assert.match(statusTip({ ...base, status: "qty" }), /7 PKT.*8 PKT.*\+1/);
  assert.match(statusTip({ ...base, status: "unit", in_uom: "BOX" }), /different/);
  assert.match(statusTip({ ...base, status: "nomv" }), /not an error/i);
  assert.match(statusTip({ ...base, status: "only" }), /no GRN with that number is uploaded/);
});
