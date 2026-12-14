// Parser for the Zeoniq "Sales Details Report" (receipt level, one line for each item on a bill). Gate 0 of ITEM_SALES_PLAN.md: it reads rows
// and returns numbers, it saves nothing and touches no database. It works on rows (not on a workbook) so it can be tested on small arrays.
//
// Layout of the file (checked on files 42 and 49 of Zeoniq/Receipt):
//   rows 0-3  title, who made it, when, "Filters: (...)" (the filter shows the whole month, never the days in the file)
//   a header row with "Item" in column B and "sum(...)" columns
//   then, repeating:  "Business Date: d/m/yyyy"  ->  "Outlet: 048-US Pizza Kota Masai"  ->  "Bill No.: X"  ->  item lines (SKU-Name in column B)
//   ->  "Subtotal: <bill no.>"  and, after the last bill of an outlet and of a date, "Subtotal: <outlet>" and "Subtotal: <date>"; at the end "Grand Total:".
// Every line is kept (RM 0 lines, negative lines, price with quantity 0) so the totals tie to the Grand Total row.

import { HQ } from "./hq-outlets";
import { reasonText, type ScopeCheck } from "./outlet-scope";

type Row = unknown[];
export type Scope = { check: (raw: unknown) => ScopeCheck };

/** One bill of an outlet-day: its number and the SKUs on it (`paid` is the SKUs with a net above 0, `all` has every SKU once). */
export type Bill = { no: string; all: string[]; paid: string[]; /** Net sales of each SKU on the bill (only for the lines of outlets that are kept). */ net?: Record<string, number> };

export type OutletDay = {
  /** Outlet key the app saves the day under (same key as the stock files). */
  key: string;
  /** HQ outlet name. */
  name: string;
  /** Outlet code in front of the name in the file ("052"). */
  code: string;
  /** Business date, "yyyy-mm-dd". */
  date: string;
  /** SKU -> [quantity, net sales]. */
  items: Record<string, [number, number]>;
  bills: number;
  lines: number;
  firstBill: string;
  lastBill: string;
  /** The lowest and highest running number of the bills of the day in this file, for each series of bill numbers (the text before the last "/":
   *  "026/39886" is in series "026", "026S/00797" in series "026S"). A bill list is not always in order, and the series count apart. */
  series: Record<string, [number, number]>;
  /** Only filled when `keepBills` is set: what is on each bill, for the pair counts. */
  billList?: Bill[];
};

export type Totals = { lines: number; net: number; qty: number; gross: number };

export type ItemSalesParse = {
  ok: boolean;
  /** Why the file was refused (not a Sales Details Report, no header, no date, ...). */
  error?: string;
  filters: string;
  days: OutletDay[];
  /** Outlets that are not one of the 46 HQ outlets, with the number of item lines left out. */
  skipped: { name: string; reason: string; lines: number }[];
  /** SKU -> name, for every line read (in scope or not). A SKU with two names is listed in `nameClashes`. */
  names: Record<string, string>;
  nameClashes: { sku: string; names: string[] }[];
  /** Sum of every item line in the file (all outlets, in scope or not). */
  parsed: Totals;
  /** The Grand Total row of the file. */
  grand: { net: number; qty: number; gross: number } | null;
  /** True when the item lines add up to the Grand Total row (net and quantity). */
  tiesToGrand: boolean;
  /** Bills whose lines do not add up to their own Subtotal row. */
  billMismatches: { bill: string; net: number; subNet: number; qty: number; subQty: number }[];
  /** Item lines that appeared before a Business Date, an Outlet or a Bill No. line (should be 0). */
  orphanLines: number;
  /** The bill number still open at the end of the file (no Subtotal row after its lines), or "" when the last bill is complete. A bill cut between two files shows here. */
  unclosedBill: string;
  /** First and last business date in the file, "yyyy-mm-dd". */
  dateFrom: string;
  dateTo: string;
};

const S = (v: unknown) => (v == null ? "" : String(v).trim());
const N = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(S(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/** "28/2/2026" -> "2026-02-28". Date only, no time zone. Returns "" when the day or month is out of range (a d/m against m/d mix-up shows here). */
export function businessDate(text: string): string {
  const m = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return "";
  const d = +m[1], mo = +m[2], y = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return "";
  const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  if (d > dim) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** The running number of a bill: "044/28472" -> 28472. A bill number with no digits at the end gives -1. */
export function billSeq(no: string): number {
  const m = String(no).match(/(\d+)\s*$/);
  return m ? parseInt(m[1], 10) : -1;
}

/** The series of a bill number: "026S/00797" -> "026S", "044/28472" -> "044", a number with no "/" -> "". */
export function billSeries(no: string): string {
  const i = String(no).lastIndexOf("/");
  return i < 0 ? "" : String(no).slice(0, i).trim();
}

/** "AP02-Crazi Garlic Twist (4pcs)" -> sku "AP02", name "Crazi Garlic Twist (4pcs)". Only the first hyphen splits (names have hyphens too). */
export function splitSku(text: string): { sku: string; name: string } {
  const t = text.trim();
  const i = t.indexOf("-");
  return i > 0 ? { sku: t.slice(0, i).trim(), name: t.slice(i + 1).trim() } : { sku: t, name: "" };
}

/** Is this file a Sales Details Report? Looks at the title and at the item columns, nothing else, so it never matches another Zeoniq report. */
export function isItemSalesReport(rows: Row[]): boolean {
  const first = rows.slice(0, 3).map((r) => S((r || [])[0]));
  if (!first.some((t) => /^Sales Details Report\b/i.test(t))) return false;
  return rows.slice(0, 12).some((r) => (r || []).some((c) => /^sum\(Item Quantity\)$/i.test(S(c))));
}

const COLS = { net: "sum(Net Sales)", qty: "sum(Item Quantity)", gross: "sum(Gross Amount Excl.)" } as const;

export function parseItemSales(rows: Row[], opts: { scope?: Scope; keepBills?: boolean } = {}): ItemSalesParse {
  const scope = opts.scope ?? HQ;
  const empty: ItemSalesParse = {
    ok: false, filters: "", days: [], skipped: [], names: {}, nameClashes: [], parsed: { lines: 0, net: 0, qty: 0, gross: 0 }, grand: null,
    tiesToGrand: false, billMismatches: [], orphanLines: 0, unclosedBill: "", dateFrom: "", dateTo: "",
  };
  if (!isItemSalesReport(rows)) return { ...empty, error: "Not a Sales Details Report." };

  const filters = rows.slice(0, 6).map((r) => S((r || [])[0])).find((t) => /^Filters:/i.test(t)) ?? "";
  // Two layouts exist. Grouped: "Business Date:" and "Outlet:" rows above the bills, the item in column B. Flat (the January files): no such rows,
  // each item line carries its own Business Date, Outlet and Item columns. Both have "Bill No.:" rows, "Subtotal:" rows and a "Grand Total:" row.
  const hi = rows.findIndex((r, i) => i < 12 && (r || []).slice(0, 4).some((c) => S(c) === "Item"));
  if (hi < 0) return { ...empty, filters, error: "The header row (Item, sum(...)) was not found." };
  const head = (rows[hi] || []).map(S);
  const col = (label: string) => head.findIndex((h) => h.toLowerCase() === label.toLowerCase());
  const cItem = col("Item"), cDate = col("Business Date"), cOutlet = col("Outlet");
  const flat = cDate >= 0 && cOutlet >= 0;
  const cNet = col(COLS.net), cQty = col(COLS.qty), cGross = col(COLS.gross);
  if (cNet < 0 || cQty < 0) return { ...empty, filters, error: "The Net Sales or Item Quantity column was not found." };

  const days = new Map<string, OutletDay>();
  const skipped = new Map<string, { reason: string; lines: number }>();
  const names = new Map<string, Set<string>>();
  const parsed: Totals = { lines: 0, net: 0, qty: 0, gross: 0 };
  let grand: ItemSalesParse["grand"] = null;
  const billMismatches: ItemSalesParse["billMismatches"] = [];
  let orphanLines = 0;

  let date = "";
  let dateText = "";
  let outletName = "";
  let outletText = "";
  let target = null as OutletDay | null; // null while the current outlet is not in scope
  let inScope = false;
  let bill: { no: string; net: number; qty: number; all: Set<string>; paid: Set<string>; bySku: Map<string, number>; counted: boolean } | null = null;
  let dateFrom = "", dateTo = "";
  let badDate = "";

  const setDate = (text: string) => {
    dateText = text;
    date = businessDate(text);
    if (!date) badDate = text;
    else { if (!dateFrom || date < dateFrom) dateFrom = date; if (!dateTo || date > dateTo) dateTo = date; }
    target = null; inScope = false; outletName = ""; outletText = "";
  };
  const setOutlet = (text: string) => {
    outletText = text;
    const m = text.match(/^([A-Za-z0-9]+)-(.*)$/);
    const code = m ? m[1] : "";
    outletName = m ? m[2].trim() : text;
    const c = scope.check(outletName);
    inScope = c.ok;
    if (c.ok && date) {
      const id = `${c.key}|${date}`;
      let d = days.get(id);
      if (!d) {
        d = { key: c.key, name: c.name, code, date, items: {}, bills: 0, lines: 0, firstBill: "", lastBill: "", series: {}, ...(opts.keepBills ? { billList: [] } : {}) };
        days.set(id, d);
      }
      target = d;
    } else target = null;
  };

  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const a = S(r[0]);
    if (a) {
      if (/^Business Date:/i.test(a)) {
        setDate(a);
        bill = null;
      } else if (/^Outlet:/i.test(a)) {
        setOutlet(a.replace(/^Outlet:\s*/i, ""));
        bill = null;
      } else if (/^Bill No\.:/i.test(a)) {
        bill = { no: a.replace(/^Bill No\.:\s*/i, ""), net: 0, qty: 0, all: new Set(), paid: new Set(), bySku: new Map(), counted: false };
      } else if (/^Subtotal:/i.test(a)) {
        const key = a.replace(/^Subtotal:\s*/i, "");
        if (bill && key === bill.no) {
          const subNet = N(r[cNet]), subQty = N(r[cQty]);
          if (Math.abs(bill.net - subNet) > 0.03 || Math.abs(bill.qty - subQty) > 0.001) billMismatches.push({ bill: bill.no, net: round2(bill.net), subNet: round2(subNet), qty: bill.qty, subQty });
          if (bill.counted && target?.billList) target.billList.push({ no: bill.no, all: [...bill.all], paid: [...bill.paid], net: Object.fromEntries(bill.bySku) });
          bill = null;
        }
      } else if (/^Grand Total/i.test(a)) {
        grand = { net: N(r[cNet]), qty: N(r[cQty]), gross: cGross >= 0 ? N(r[cGross]) : 0 };
      }
      continue;
    }
    const item = S(r[cItem]);
    if (!item) continue;
    // An item line. In the flat layout it names its own date and outlet.
    if (flat) {
      const dt = S(r[cDate]), ot = S(r[cOutlet]);
      if (dt !== dateText) setDate(dt);
      if (ot !== outletText && !badDate) setOutlet(ot);
    }
    const net = N(r[cNet]), qty = N(r[cQty]), gross = cGross >= 0 ? N(r[cGross]) : 0;
    parsed.lines++; parsed.net += net; parsed.qty += qty; parsed.gross += gross;
    if (!bill || !date || !outletName) { orphanLines++; continue; }
    bill.net += net; bill.qty += qty;
    const { sku, name } = splitSku(item);
    if (name) { if (!names.has(sku)) names.set(sku, new Set()); names.get(sku)!.add(name); }
    if (target && inScope) {
      if (!bill.counted) {
        bill.counted = true;
        target.bills++;
        if (!target.firstBill) target.firstBill = bill.no;
        target.lastBill = bill.no;
        const sr = billSeries(bill.no), n = billSeq(bill.no);
        const cur = target.series[sr];
        if (!cur) target.series[sr] = [n, n];
        else { if (n < cur[0]) cur[0] = n; if (n > cur[1]) cur[1] = n; }
      }
      const cur = target.items[sku] ?? (target.items[sku] = [0, 0]);
      cur[0] += qty; cur[1] = round2(cur[1] + net);
      target.lines++;
      bill.all.add(sku);
      bill.bySku.set(sku, (bill.bySku.get(sku) ?? 0) + net);
      if (net > 0) bill.paid.add(sku);
    } else {
      const c = scope.check(outletName);
      const s = skipped.get(outletName) ?? { reason: c.ok ? "" : reasonText(c.reason), lines: 0 };
      s.lines++;
      skipped.set(outletName, s);
    }
  }

  if (badDate) return { ...empty, filters, error: `A Business Date could not be read: "${badDate}".` };
  if (!days.size && !skipped.size) return { ...empty, filters, error: "No item lines were found." };

  parsed.net = round2(parsed.net); parsed.gross = round2(parsed.gross);
  const tiesToGrand = !!grand && Math.abs(parsed.net - grand.net) <= 0.05 && Math.abs(parsed.qty - grand.qty) <= 0.001;
  const nameObj: Record<string, string> = {};
  const clashes: ItemSalesParse["nameClashes"] = [];
  for (const [sku, set] of names) {
    const list = [...set];
    nameObj[sku] = list[0];
    if (list.length > 1) clashes.push({ sku, names: list });
  }
  for (const d of days.values()) for (const k of Object.keys(d.items)) d.items[k][1] = round2(d.items[k][1]);

  return {
    ok: true, filters, days: [...days.values()],
    skipped: [...skipped.entries()].map(([name, v]) => ({ name, reason: v.reason, lines: v.lines })),
    names: nameObj, nameClashes: clashes, parsed, grand, tiesToGrand, billMismatches, orphanLines,
    unclosedBill: (bill as { no: string } | null)?.no ?? "", dateFrom, dateTo,
  };
}

/** Counts how many bills carry each pair of SKUs (a < b). `paidOnly` uses the paid SKUs of a bill, otherwise every SKU on it. */
export function countPairs(bills: Bill[], paidOnly: boolean, into: Map<string, number> = new Map()): Map<string, number> {
  for (const b of bills) {
    const list = [...(paidOnly ? b.paid : b.all)].sort();
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const k = `${list[i]}\u0000${list[j]}`;
      into.set(k, (into.get(k) ?? 0) + 1);
    }
  }
  return into;
}
