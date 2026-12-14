// The part of "POS items" upload that needs no browser and no database: turn the rows of one Sales Details Report into what is saved, check the
// file against the files already saved (same outlet and day twice, an overlapping export, a bill cut between two files) and cut the pairs
// into chunks. src/lib/item-sales-db.ts does the saving, src/components/item-sales-upload.tsx the screen. Gate 2 of ITEM_SALES_PLAN_TECHNICAL.md.
// It imports only the parser and the name resolver, so it is tested on its own (tests/item-sales-upload.test.ts).

import { billSeq, billSeries, countPairs, isItemSalesReport, parseItemSales, type ItemSalesParse, type Scope } from "./parse-item-sales";
import type { ItemMatch } from "./item-canonical";
import { buildReport, type FileRead, type Item, type Report } from "./upload-report";

type Row = unknown[];

/** One outlet-day of a file, as kept in item_files.days: enough to compare it with another file. `series` is the lowest and highest bill number for
 *  each series of bill numbers ("026" and "026S" count apart). `min` and `max` are what the first version kept (read when `series` is missing). */
export type DayMeta = { key: string; date: string; first: string; last: string; bills: number; series?: Record<string, [number, number]>; min?: string; max?: string };
export type FileMeta = { hash: string; name: string; days: DayMeta[] };

/** An outlet-day ready to save: items under the catalog name {name: [quantity, net]}. */
export type PreparedDay = { key: string; outlet: string; code: string; date: string; items: Record<string, [number, number]>; bills: number; lines: number };
/** A name that is not saved: packaging and crust lines ("excluded", as the old file did) or a name that is no menu item ("none"). */
export type LeftOut = { name: string; how: "excluded" | "none"; qty: number; net: number };

export type PreparedFile =
  | { ok: false; reason: "not-item-report" | "blocked"; message: string }
  | {
      ok: true;
      layout: "grouped" | "flat";
      filters: string;
      days: PreparedDay[];
      meta: DayMeta[];
      leftOut: LeftOut[];
      skipped: ItemSalesParse["skipped"];
      lines: number;
      bills: number;
      net: number;
      dateFrom: string;
      dateTo: string;
      /** For the pairs: bills with at least one counted item, bills for each item, and the pairs [a, b, bills] with a < b. */
      pairs: { bills: number; items: Record<string, number>; list: [string, string, number][] };
      /** The basket sums (item_bills.size_sum and net_sum, item_basket_month): `items` {name: [items on the bills with it, net of those bills]},
       *  `months` {"yyyy-mm-01": [bills, items on them, net of them]}. See categoryOf below for what counts as an item on a bill. */
      basket: { items: Record<string, [number, number]>; months: Record<string, [number, number, number]> };
    };

/** A file with other filters (voided items, non-sale lines) is not the report the totals were checked against (risk 16 of the plan). */
export function filtersOk(filters: string): boolean {
  return /Status Equal Active/i.test(filters) && /Sales Mode Not Equal Non-sale/i.test(filters) && /Voided Item Equal No/i.test(filters);
}

export const fmtRm = (n: number) => `RM ${Math.round(n).toLocaleString("en")}`;

/** SHA-256 of a file, hex. Used as the id of the file in item_files. */
export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Reads one report. `resolve` joins a receipt name to a catalog name (src/lib/item-canonical.ts). Refuses a file that is not a Sales Details Report,
 * has other filters, does not add up to its own Grand Total or has a bill that does not add up to its own Subtotal. `categoryOf` gives the category of a
 * catalog name: for the items on a bill, add-ons and combo names are not counted (the pizzas inside a combo are), as the old basket page said.
 */
export function prepareItemFile(rows: Row[], resolve: (raw: string) => ItemMatch, scope?: Scope, categoryOf?: (name: string) => string): PreparedFile {
  if (!isItemSalesReport(rows)) return { ok: false, reason: "not-item-report", message: "This is not a Sales Details Report." };
  const r = parseItemSales(rows, { keepBills: true, ...(scope ? { scope } : {}) });
  if (!r.ok) return { ok: false, reason: "blocked", message: r.error ?? "The file could not be read." };
  if (!filtersOk(r.filters)) return { ok: false, reason: "blocked", message: "The report was exported with other filters than Status Active, Sales Mode not Non-sale and Voided Item No, so it is not the report this page checks. Export it again with those filters." };
  if (!r.tiesToGrand) return { ok: false, reason: "blocked", message: "The item lines do not add up to the Grand Total of the file (net or quantity), so nothing was saved. The file may be cut or damaged." };
  if (r.billMismatches.length) return { ok: false, reason: "blocked", message: `${r.billMismatches.length} bill${r.billMismatches.length === 1 ? "" : "s"} do not add up to their own Subtotal (for example ${r.billMismatches[0].bill}), so nothing was saved.` };
  if (!r.days.length) {
    const left = r.skipped.map((s) => s.name).slice(0, 4).join(", ");
    return { ok: false, reason: "blocked", message: `None of the outlets in this file are among the 46 HQ outlets${left ? ` (${left})` : ""}, so nothing was saved.` };
  }

  const cache = new Map<string, ItemMatch>();
  const matchOf = (sku: string) => {
    let m = cache.get(sku);
    if (!m) { m = resolve(r.names[sku] ?? ""); cache.set(sku, m); }
    return m;
  };
  const left = new Map<string, LeftOut>();
  const days: PreparedDay[] = [];
  let net = 0;
  for (const d of r.days) {
    const items: Record<string, [number, number]> = {};
    for (const [sku, [q, n]] of Object.entries(d.items)) {
      const m = matchOf(sku);
      if (!m.name) {
        const name = r.names[sku] ?? sku;
        const l = left.get(name) ?? { name, how: m.how === "excluded" ? "excluded" : "none", qty: 0, net: 0 };
        l.qty += q; l.net += n; left.set(name, l);
        continue;
      }
      const cur = items[m.name] ?? (items[m.name] = [0, 0]);
      cur[0] += q; cur[1] = Math.round((cur[1] + n) * 100) / 100;
      net += n;
    }
    days.push({ key: d.key, outlet: d.name, code: d.code, date: d.date, items, bills: d.bills, lines: d.lines });
  }

  // Pairs: a bill carries an item when any line of it is on the bill (the old basket file's rule), left-out names not counted.
  const itemBills: Record<string, number> = {};
  const pairBills = new Map<string, number>();
  const basketItems: Record<string, [number, number]> = {};
  const basketMonths: Record<string, [number, number, number]> = {};
  const notAnItem = (name: string) => { const c = categoryOf?.(name); return c === "Add-ons" || c === "Combos and deals"; };
  let billsCounted = 0;
  for (const d of r.days) {
    const month = d.date.slice(0, 7) + "-01";
    const sets = d.billList!.map((b) => {
      const s = new Set<string>();
      let netOfBill = 0;
      for (const sku of b.all) { const m = matchOf(sku); if (m.name) { s.add(m.name); netOfBill += b.net?.[sku] ?? 0; } }
      return { no: b.no, all: [...s], paid: [] as string[], netOfBill };
    }).filter((b) => b.all.length);
    billsCounted += sets.length;
    for (const b of sets) {
      const size = b.all.filter((n) => !notAnItem(n)).length;
      for (const n of b.all) {
        itemBills[n] = (itemBills[n] ?? 0) + 1;
        const bi = basketItems[n] ?? (basketItems[n] = [0, 0]);
        bi[0] += size; bi[1] += b.netOfBill;
      }
      const bm = basketMonths[month] ?? (basketMonths[month] = [0, 0, 0]);
      bm[0] += 1; bm[1] += size; bm[2] += b.netOfBill;
    }
    countPairs(sets, false, pairBills);
  }
  for (const v of Object.values(basketItems)) v[1] = Math.round(v[1] * 100) / 100;
  for (const v of Object.values(basketMonths)) v[2] = Math.round(v[2] * 100) / 100;
  const list: [string, string, number][] = [...pairBills.entries()].map(([k, c]) => { const [a, b] = k.split("\u0000"); return [a, b, c] as [string, string, number]; });

  const meta: DayMeta[] = r.days.map((d) => ({ key: d.key, date: d.date, first: d.firstBill, last: d.lastBill, bills: d.bills, series: d.series }));
  return {
    ok: true,
    layout: rows.slice(0, 12).some((x) => (x ?? []).some((c) => String(c ?? "").trim() === "Business Date")) ? "flat" : "grouped",
    filters: r.filters, days, meta,
    leftOut: [...left.values()].sort((a, b) => b.net - a.net),
    skipped: r.skipped, lines: r.parsed.lines, bills: r.days.reduce((t, d) => t + d.bills, 0), net: Math.round(net * 100) / 100,
    dateFrom: r.dateFrom, dateTo: r.dateTo,
    pairs: { bills: billsCounted, items: itemBills, list },
    basket: { items: basketItems, months: basketMonths },
  };
}

export type Compare = { blocked: { message: string } | null; continued: Set<string> };

/** The bill ranges of a day for each series. A day saved by the first version has only `min` and `max`, which are read as far as they go. */
function rangesOf(d: DayMeta): Record<string, [number, number]> {
  if (d.series) return d.series;
  const out: Record<string, [number, number]> = {};
  const add = (no: string | undefined) => {
    if (!no) return;
    const sr = billSeries(no), n = billSeq(no);
    const cur = out[sr];
    if (!cur) out[sr] = [n, n];
    else { if (n < cur[0]) cur[0] = n; if (n > cur[1]) cur[1] = n; }
  };
  add(d.min); add(d.max);
  return out;
}

/**
 * Compares the outlet-days of a new file with the files already saved. The bills of an outlet-day in two files must not overlap, series by series:
 * when the ranges share more than one bill the file is an overlapping export and is blocked. When they share exactly one bill at the edge, that
 * bill was cut between the two files: it is added, and counted once (`continued`, by "KEY|date").
 */
export function compareWithSaved(file: DayMeta[], saved: FileMeta[]): Compare {
  const continued = new Set<string>();
  for (const d of file) {
    const mine = rangesOf(d);
    for (const s of saved) {
      for (const o of s.days) {
        if (o.key !== d.key || o.date !== d.date) continue;
        const theirs = rangesOf(o);
        for (const [sr, [lo, hi]] of Object.entries(mine)) {
          const t = theirs[sr];
          if (!t) continue;
          const [olo, ohi] = t;
          if (lo < 0 || hi < 0 || olo < 0 || ohi < 0) continue; // a bill number with no running number cannot be compared
          const from = Math.max(lo, olo), to = Math.min(hi, ohi);
          if (from < to) return { blocked: { message: `Its bills of ${d.key} on ${d.date} overlap the bills of the saved file "${s.name}" (series ${sr || "-"}, ${olo} to ${ohi}), so it would be counted twice. Nothing was saved.` }, continued };
          if (from === to) continued.add(`${d.key}|${d.date}`);
        }
      }
    }
  }
  return { blocked: null, continued };
}

/** The pairs cut into chunks that stay small (the first chunk also carries the bills of each item). */
export function chunkPairs(p: { items: Record<string, number>; list: [string, string, number][] }, perChunk = 6000): { items: Record<string, number>; pairs: [string, string, number][] }[] {
  const out: { items: Record<string, number>; pairs: [string, string, number][] }[] = [];
  for (let i = 0; i < Math.max(p.list.length, 1); i += perChunk) out.push({ items: i === 0 ? p.items : {}, pairs: p.list.slice(i, i + perChunk) });
  return out;
}

/** The months ("yyyy-mm-01") a set of days falls in, for rebuild_item_month. */
export function monthsOf(days: { date: string }[]): string[] {
  return [...new Set(days.map((d) => d.date.slice(0, 7) + "-01"))].sort();
}

/** What happened to one file of an upload. */
export type ItemFileResult = {
  name: string;
  status: "saved" | "preview" | "already" | "blocked" | "not-item" | "failed";
  /** One sentence about what happened to the file. */
  detail: string;
  days: number;
  bills: number;
  net: number;
  /** Names that were read but not saved (packaging, crust options, names that are no menu item). */
  leftOut: LeftOut[];
  /** Outlets in the file that are not among the 46 HQ outlets. */
  otherOutlets: string[];
  /** The outlet-days of the file as "OUTLETKEY|yyyy-mm-dd". */
  dayIds: string[];
};

/** The sentences about what was read but not saved, or "" when there is nothing to say. */
export function leftOutNote(r: Pick<ItemFileResult, "leftOut" | "otherOutlets">): string {
  const parts: string[] = [];
  const none = r.leftOut.filter((l) => l.how === "none");
  if (none.length) parts.push(`Not a menu item, so not saved: ${none.slice(0, 4).map((l) => `${l.name} (${fmtRm(l.net)})`).join(", ")}${none.length > 4 ? ` and ${none.length - 4} more` : ""}.`);
  if (r.otherOutlets.length) parts.push(`Not one of the 46 HQ outlets, so left out: ${r.otherOutlets.slice(0, 4).join(", ")}${r.otherOutlets.length > 4 ? ` and ${r.otherOutlets.length - 4} more` : ""}.`);
  return parts.join(" ");
}

/** The result dialog of the Upload page (src/lib/upload-report.ts, shown by uploadResultDialog), the same as for every other file type. */
export function reportOf(results: ItemFileResult[]): Report {
  const reads: FileRead[] = results.map((r) => ({ name: r.name, kind: "POS items", days: r.days }));
  const failed: Item[] = results.filter((r) => r.status === "blocked" || r.status === "failed" || r.status === "not-item").map((r) => ({ name: r.name, detail: r.detail }));
  const notes: Item[] = [];
  for (const r of results) {
    if (r.status === "blocked" || r.status === "failed" || r.status === "not-item") continue;
    const text = [r.status === "preview" || r.status === "already" ? r.detail : "", leftOutNote(r)].filter(Boolean).join(" ");
    if (text) notes.push({ name: r.name, detail: text });
  }
  return buildReport(reads, failed, notes);
}
