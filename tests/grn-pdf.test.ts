import { test } from "node:test";
import assert from "node:assert/strict";
import { grnsFromPages, ingestGrn, type GrnPage } from "../src/lib/parse-extra.ts";
import type { Store } from "../src/lib/types.ts";

// One item column as the PDF reader sees it: the code, a long description and the quantity with its unit.
const col = (n: number, qty = 2) => [`USRW${String(n).padStart(5, "0")}`, `ITEM DESCRIPTION ${n}`, `${qty} PKT`];
// A page with an optional header (GRN number, date, storage) and some item columns.
function page(items: number[], head?: { no: string | string[]; date?: string }): GrnPage {
  const groups = items.map((n) => col(n));
  const nos = head ? ([] as string[]).concat(head.no) : [];
  const strs = [...(head ? [...nos, head.date ?? "15-May-2026", "ANGGUN CITY [RM]"] : []), ...groups.flat()];
  return { strs, groups };
}

test("a PDF with one GRN over several pages gives one GRN with all its items", () => {
  const r = grnsFromPages([page([1, 2, 3], { no: "GRN/26/0003704", date: "01-May-2026" }), page([4, 5]), page([6])]);
  assert.equal(r.grns.length, 1);
  assert.equal(r.grns[0].no, "GRN/26/0003704");
  assert.equal(r.grns[0].date, "01/05/2026");
  assert.equal(r.grns[0].storage, "ANGGUN CITY [RM]");
  assert.equal(r.grns[0].items.length, 6);
  assert.deepEqual(r.warnings, []);
});

test("a second GRN number starts a new GRN and the pages after it belong to it", () => {
  // The 15 May file: a one-line GRN, then a long one over four pages.
  const r = grnsFromPages([page([1], { no: "GRN/26/0004190" }), page([2, 3], { no: "GRN/26/0004191" }), page([4, 5, 6]), page([7]), page([])]);
  assert.deepEqual(
    r.grns.map((g) => [g.no, g.items.length]),
    [
      ["GRN/26/0004190", 1],
      ["GRN/26/0004191", 6],
    ],
  );
  assert.deepEqual(r.warnings, []);
});

test("a page that repeats the open GRN number is a continuation, not a new GRN", () => {
  const r = grnsFromPages([page([1, 2], { no: "GRN/26/0000001" }), page([3, 4], { no: "GRN/26/0000001" })]);
  assert.equal(r.grns.length, 1);
  assert.equal(r.grns[0].items.length, 4);
});

test("a page with two GRN numbers is kept under the first and reported", () => {
  const r = grnsFromPages([page([1, 2], { no: ["GRN/26/0000010", "GRN/26/0000011"] })]);
  assert.equal(r.grns.length, 1);
  assert.equal(r.grns[0].no, "GRN/26/0000010");
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /2 GRN numbers/);
});

test("an item code whose quantity could not be read is reported, not dropped silently", () => {
  const bad = page([1, 2], { no: "GRN/26/0000020" });
  bad.strs.push("USRW00099"); // a code with no quantity column
  const r = grnsFromPages([bad]);
  assert.equal(r.grns[0].items.length, 2);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /3 item codes were found but 2 lines were read/);
});

test("a PDF with no GRN number gives a GRN without a number, which ingestGrn refuses", () => {
  const r = grnsFromPages([page([1, 2])]);
  assert.equal(r.grns[0].no, "");
  assert.equal(ingestGrn({} as Store, r.grns[0]), null);
});

test("uploading a corrected GRN again replaces the one with the same number instead of keeping both", () => {
  const store = {} as Store;
  const wrong = { no: "GRN/26/0004190", storage: "ANGGUN CITY [RM]", date: "15/05/2026", items: [col(1), col(2), col(3)].map((c, i) => ({ code: c[0], desc: c[1], qty: 2, uom: "PKT", i })) };
  const right = { ...wrong, items: wrong.items.slice(0, 1) };
  const key = ingestGrn(store, wrong);
  assert.ok(key);
  assert.equal(store[key!].grns?.length, 1);
  assert.equal(store[key!].grns?.[0].items.length, 3);
  ingestGrn(store, right);
  assert.equal(store[key!].grns?.length, 1);
  assert.equal(store[key!].grns?.[0].items.length, 1);
});
