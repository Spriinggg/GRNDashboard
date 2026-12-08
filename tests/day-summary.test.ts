import { test } from "node:test";
import assert from "node:assert/strict";
import { isMissingTable, summaryDayRows, summaryToDayRow } from "../src/lib/day-summary.ts";
import type { SummaryRow } from "../src/lib/day-summary.ts";

const row = (o: Partial<SummaryRow> = {}): SummaryRow => ({
  id: "AMPANG|25/11/2026",
  outlet_key: "AMPANG",
  outlet: "Ampang",
  date: "25/11/2026",
  date_iso: "2026-11-25",
  counted: true,
  n_counts: 2,
  has_grn: true,
  has_ded: true,
  variance: -23.4,
  sample: false,
  ...o,
});

test("a day with all three checks is complete", () => {
  const r = summaryToDayRow(row(), []);
  assert.equal(r.complete, true);
  assert.equal(r.missing, 0);
  assert.equal(r.key, "AMPANG|25/11/2026");
  assert.equal(r.iso, "2026-11-25");
  assert.equal(r.total, -23.4);
  assert.equal(r.nCounts, 2);
});

test("each missing check counts once", () => {
  const r = summaryToDayRow(row({ counted: false, n_counts: 0, has_grn: false, variance: 0 }), []);
  assert.equal(r.missing, 2);
  assert.equal(r.complete, false);
  assert.equal(r.counted, false);
  assert.equal(r.grn, false);
  assert.equal(r.ded, true);
});

test("a sample day counts its GRN only when sample GRN documents are loaded", () => {
  const sample = row({ sample: true, has_grn: false });
  assert.equal(summaryToDayRow(sample, []).grn, false);
  assert.equal(summaryToDayRow(sample, ["GRN/1"]).grn, true);
  assert.equal(summaryToDayRow(row({ sample: false, has_grn: false }), ["GRN/1"]).grn, false);
});

test("the variance can come back from the database as text", () => {
  assert.equal(summaryToDayRow(row({ variance: "12.5" as unknown as number }), []).total, 12.5);
  assert.equal(summaryToDayRow(row({ variance: null as unknown as number }), []).total, 0);
});

test("rows come newest day first, then by outlet name", () => {
  const rows = summaryDayRows(
    [
      row({ id: "B|24/11/2026", outlet: "Banting", date_iso: "2026-11-24", date: "24/11/2026" }),
      row({ id: "A|25/11/2026", outlet: "Ampang", date_iso: "2026-11-25" }),
      row({ id: "C|25/11/2026", outlet: "Citta Mall", date_iso: "2026-11-25" }),
      row({ id: "Z|01/01/2026", outlet: "Zed", date_iso: "2026-01-01", date: "01/01/2026" }),
    ],
    [],
  );
  assert.deepEqual(
    rows.map((r) => r.outlet),
    ["Ampang", "Citta Mall", "Banting", "Zed"],
  );
});

test("a missing table is told apart from a failed request", () => {
  assert.equal(isMissingTable({ code: "PGRST205", message: "Could not find the table 'public.day_summary' in the schema cache" }), true);
  assert.equal(isMissingTable({ code: "42P01" }), true);
  assert.equal(isMissingTable({ status: 404 }), true);
  assert.equal(isMissingTable({ code: "57014", message: "canceling statement due to statement timeout" }), false);
  assert.equal(isMissingTable(new TypeError("Failed to fetch")), false);
  assert.equal(isMissingTable(null), false);
});
