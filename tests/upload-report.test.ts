import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport, uploadFraction } from "../src/lib/upload-report.ts";

const files = [
  { name: "a.xlsx", kind: "Stock count", days: 1 },
  { name: "b.xlsx", kind: "POS sales", days: 46 },
  { name: "c.xlsx", kind: "Stock movement", days: 43 },
  { name: "d.xlsx", kind: "", days: 0 },
];

test("each file is added, added with a note, or not added, in the order they were chosen", () => {
  const r = buildReport(
    files,
    [{ name: "d.xlsx", detail: "Not recognised." }],
    [{ name: "c.xlsx", detail: "Left out: Kulim Kedah." }],
  );
  assert.deepEqual(r.rows.map((x) => [x.name, x.status]), [["a.xlsx", "added"], ["b.xlsx", "added"], ["c.xlsx", "warning"], ["d.xlsx", "failed"]]);
  assert.deepEqual(r.counts, { added: 2, warning: 1, failed: 1 });
  assert.equal(r.rows[2].detail, "Left out: Kulim Kedah.");
  assert.equal(r.rows[3].detail, "Not recognised.");
  assert.equal(r.rows[1].days, 46);
});

test("a note that does not belong to a file is kept apart, and several notes on one file are joined", () => {
  const r = buildReport(
    files.slice(0, 2),
    [],
    [
      { name: "a.xlsx", detail: "One." },
      { name: "a.xlsx", detail: "Two." },
      { name: "6 counts flagged", detail: "Saved as they are." },
    ],
  );
  assert.equal(r.rows[0].detail, "One. Two.");
  assert.deepEqual(r.extra, [{ name: "6 counts flagged", detail: "Saved as they are." }]);
  assert.equal(r.counts.warning, 1);
});

test("the dialog is only needed when something is not plainly added", () => {
  assert.equal(buildReport(files.slice(0, 2), [], []).needsLook, false);
  assert.equal(buildReport(files.slice(0, 2), [], [{ name: "x", detail: "y" }]).needsLook, true);
  assert.equal(buildReport(files.slice(0, 2), [{ name: "a.xlsx", detail: "bad" }], []).needsLook, true);
});

test("when every file failed, nothing was added", () => {
  const r = buildReport(files.slice(0, 2), [{ name: "a.xlsx", detail: "x" }, { name: "b.xlsx", detail: "y" }], []);
  assert.equal(r.allFailed, true);
  assert.equal(buildReport(files.slice(0, 2), [{ name: "a.xlsx", detail: "x" }], []).allFailed, false);
});

test("the ring moves with the files read, then with the days saved", () => {
  assert.equal(uploadFraction({ stage: "reading", done: 2, total: 5 }), 0.4);
  assert.equal(uploadFraction({ stage: "saving", done: 40, total: 54 }), 40 / 54);
  assert.equal(uploadFraction({ stage: "saving", done: 0, total: 0 }), null);
  assert.equal(uploadFraction({ stage: "reading", done: 9, total: 5 }), 1);
});
