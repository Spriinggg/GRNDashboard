import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFeeRows, daysOf, isManhattan, periodOfDay, totalsOf } from "../src/lib/shopee-fees.ts";
import type { InvoiceRow, Resolution } from "../src/lib/shopee-fees.ts";

const inv = (o: Partial<InvoiceRow> = {}): InvoiceRow => ({
  invoice_no: "MYSPFPF20261202INV0000001",
  store: "US Pizza - Taipan",
  period_from: "2026-11-01",
  period_to: "2026-11-15",
  invoice_date: "2026-11-17",
  description: "Commission Fee",
  amount: 100,
  tax: 8,
  total: 108,
  ...o,
});

const resolve = (store: string): Resolution => {
  if (store === "US Pizza - Taipan") return { status: "mapped", grnName: "USJ Taipan" };
  if (store === "US Pizza - Citta Mall") return { status: "mapped", grnName: "Citta Mall" };
  if (store === "US Pizza - Kulim") return { status: "excluded", reason: "excluded" };
  return { status: "unmapped", reason: "not listed" };
};

const days = (m: Record<string, number>) => new Map(Object.entries(m));

test("a day belongs to the half-month Shopee invoices cover", () => {
  assert.deepEqual(periodOfDay("2026-11-01"), { from: "2026-11-01", to: "2026-11-15" });
  assert.deepEqual(periodOfDay("2026-11-15"), { from: "2026-11-01", to: "2026-11-15" });
  assert.deepEqual(periodOfDay("2026-11-16"), { from: "2026-11-16", to: "2026-11-30" });
  assert.deepEqual(periodOfDay("2026-12-31"), { from: "2026-12-16", to: "2026-12-31" });
  assert.deepEqual(periodOfDay("2026-02-20"), { from: "2026-02-16", to: "2026-02-28" });
});

test("daysOf lists every day of the period, both ends included", () => {
  assert.equal(daysOf({ from: "2026-02-16", to: "2026-02-28" }).length, 13);
  assert.equal(daysOf({ from: "2026-11-01", to: "2026-11-15" }).length, 15);
  assert.deepEqual(daysOf({ from: "2026-11-30", to: "2026-12-01" }), ["2026-11-30", "2026-12-01"]);
});

test("Manhattan stores are told apart", () => {
  assert.equal(isManhattan("The Manhattan FISH MARKET - Kota"), true);
  assert.equal(isManhattan("TMFM - Landmark"), true);
  assert.equal(isManhattan("US Pizza - Taipan"), false);
});

test("commission, ads and net sales come together for one outlet and half-month", () => {
  const invoices = [
    inv({ amount: 400 }),
    inv({ description: "Ads Package", amount: 30, tax: 2.4 }),
    inv({ invoice_no: "MYSPFPF20261202INV0000002", description: "Marketing Ads", amount: 20, tax: 1.6 }),
  ];
  const net = new Map([["USJ Taipan", days({ "2026-11-01": 1000, "2026-11-10": 1500, "2026-11-20": 999 })]]);
  const r = buildFeeRows(invoices, resolve, net).rows.find((x) => x.from === "2026-11-01")!;
  assert.equal(r.outlet, "USJ Taipan");
  assert.equal(r.commission, 400);
  assert.equal(r.ads, 50);
  assert.equal(r.fees, 450);
  assert.equal(r.tax, 12);
  assert.equal(r.invoices, 2);
  assert.equal(r.net, 2500); // the sale on the 20th belongs to the next half-month
  assert.equal(r.left, 2050);
  assert.equal(r.pct, 18);
  assert.equal(r.status, "ok");
});

test("the rental fee is not part of commission and fees", () => {
  const invoices = [inv({ amount: 100 }), inv({ description: "SIM Card and EDC Rental Fee", amount: 15, tax: 0.9 })];
  const net = new Map([["USJ Taipan", days({ "2026-11-02": 1000 })]]);
  const r = buildFeeRows(invoices, resolve, net).rows[0];
  assert.equal(r.fees, 100);
  assert.equal(r.tax, 8);
});

test("Manhattan and excluded outlets are left out and listed, unknown stores are reported", () => {
  const invoices = [
    inv(),
    inv({ store: "The Manhattan FISH MARKET - Kota", amount: 500 }),
    inv({ store: "US Pizza - Kulim", amount: 70 }),
    inv({ store: "US Pizza - Nowhere", amount: 55 }),
    inv({ store: "US Pizza - Nowhere", description: "Ads Package", amount: 5 }),
  ];
  const res = buildFeeRows(invoices, resolve, new Map());
  assert.equal(res.rows.length, 1);
  assert.deepEqual(res.ignored.map((x) => [x.store, x.why]), [["The Manhattan FISH MARKET - Kota", "manhattan"], ["US Pizza - Kulim", "excluded"]]);
  assert.deepEqual(res.unmatched, [{ store: "US Pizza - Nowhere", lines: 2, amount: 60 }]);
});

test("sales without an invoice, and an invoice without sales, are marked and kept out of the totals", () => {
  const invoices = [inv({ amount: 100 }), inv({ store: "US Pizza - Citta Mall", invoice_no: "MYSPFPF20261202INV0000009", amount: 50 })];
  const net = new Map([
    ["USJ Taipan", days({ "2026-11-02": 1000, "2026-12-03": 700 })], // December has no invoice yet
  ]);
  const { rows } = buildFeeRows(invoices, resolve, net);
  const by = (o: string, from: string) => rows.find((r) => r.outlet === o && r.from === from)!;
  assert.equal(by("USJ Taipan", "2026-12-01").status, "no-invoice");
  assert.equal(by("USJ Taipan", "2026-12-01").net, 700);
  assert.equal(by("Citta Mall", "2026-11-01").status, "no-sales");
  assert.equal(by("Citta Mall", "2026-11-01").net, null);
  const t = totalsOf(rows);
  assert.equal(t.rows, 1);
  assert.equal(t.noInvoice, 1);
  assert.equal(t.noSales, 1);
  assert.equal(t.net, 1000);
  assert.equal(t.fees, 100);
  assert.equal(t.pct, 10);
});

test("rows come newest half-month first, then by outlet", () => {
  const invoices = [inv(), inv({ period_from: "2026-10-16", period_to: "2026-10-31", invoice_no: "MYSPFPF20261102INV0000003" })];
  const net = new Map([["USJ Taipan", days({ "2026-11-02": 1, "2026-10-20": 1 })]]);
  const rows = buildFeeRows(invoices, resolve, net).rows;
  assert.deepEqual(rows.map((r) => r.from), ["2026-11-01", "2026-10-16"]);
});

test("a zero-sales period gives no percent", () => {
  const net = new Map([["USJ Taipan", days({ "2026-11-02": 0 })]]);
  const r = buildFeeRows([inv()], resolve, net).rows[0];
  assert.equal(r.net, 0);
  assert.equal(r.pct, null);
});

// ---- allocateInvoices: the fees of an invoice spread over the days of its half-month ----
import { allocateInvoices } from "../src/lib/shopee-fees.ts";

const sumFees = (m: Map<string, { commission: number; ads: number }> | undefined) => {
  let c = 0;
  let a = 0;
  for (const v of m?.values() ?? []) {
    c += Math.round(v.commission * 100);
    a += Math.round(v.ads * 100);
  }
  return [c / 100, a / 100];
};

test("the fees of a half-month add up to the invoice to the sen, commission by the food price and ads evenly", () => {
  const invoices = [inv({ amount: 100.01 }), inv({ description: "Ads Package", amount: 10 })];
  const gross = new Map([["USJ Taipan", days({ "2026-11-02": 300, "2026-11-03": 100 })]]);
  const out = allocateInvoices(invoices, resolve, gross).get("USJ Taipan")!;
  assert.deepEqual([...out.keys()], ["2026-11-02", "2026-11-03"]); // only the days with Shopee sales
  assert.deepEqual(sumFees(out), [100.01, 10]);
  assert.ok(out.get("2026-11-02")!.commission > out.get("2026-11-03")!.commission * 2.9); // three times the food price, about three times the commission
  assert.equal(out.get("2026-11-02")!.ads, 5);
});

test("a half-month with no Shopee sales loaded still gets its fees, spread over every day", () => {
  const out = allocateInvoices([inv({ amount: 150 })], resolve, new Map()).get("USJ Taipan")!;
  assert.equal(out.size, 15);
  assert.deepEqual(sumFees(out), [150, 0]);
  assert.equal(out.get("2026-11-01")!.commission, 10);
});

test("a remainder of a sen is kept, not lost", () => {
  const out = allocateInvoices([inv({ amount: 100 })], resolve, new Map()).get("USJ Taipan")!; // 100 / 15 does not divide evenly
  assert.deepEqual(sumFees(out), [100, 0]);
});

test("rental, Manhattan, excluded and unknown stores are not allocated", () => {
  const invoices = [
    inv({ description: "SIM Card and EDC Rental Fee", amount: 15 }),
    inv({ store: "The Manhattan FISH MARKET - Kota", amount: 500 }),
    inv({ store: "US Pizza - Kulim", amount: 70 }),
    inv({ store: "US Pizza - Nowhere", amount: 55 }),
  ];
  assert.equal(allocateInvoices(invoices, resolve, new Map()).size, 0);
});

test("two half-months of the same outlet do not mix", () => {
  const invoices = [inv({ amount: 150 }), inv({ invoice_no: "MYSPFPF20261202INV0000005", period_from: "2026-11-16", period_to: "2026-11-30", amount: 300 })];
  const out = allocateInvoices(invoices, resolve, new Map()).get("USJ Taipan")!;
  assert.equal(out.size, 30);
  assert.deepEqual(sumFees(new Map([...out].filter(([d]) => d < "2026-11-16"))), [150, 0]);
  assert.deepEqual(sumFees(new Map([...out].filter(([d]) => d >= "2026-11-16"))), [300, 0]);
});
