// Gate 0 dry run of ITEM_SALES_PLAN.md: reads every Sales Details Report in a folder with src/lib/parse-item-sales.ts, saves nothing in the
// database, and writes a result file (real sales figures, so keep it out of the repository and out of public/).
//
//   node --max-old-space-size=6000 --import ./tests/register-ts-paths.mjs scripts/item-sales-dry-run.mts <receipt folder> <reference folder> <result file>
//
// <reference folder> holds item-sales.json and item-baskets.json (item-sales-reference/), the parity target.
import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { countPairs, parseItemSales, type Bill } from "../src/lib/parse-item-sales.ts";
import { HQ } from "../src/lib/hq-outlets.ts";
import { normName } from "../src/lib/outlet-scope.ts";

const [dir, refDir, outFile] = process.argv.slice(2);
if (!dir || !refDir || !outFile) throw new Error("usage: <receipt folder> <reference folder> <result file>");

// Malaysia scope for the parity check (the reference JSON says "Malaysia outlets"): everything except the Singapore outlets "SGnn-US Pizza - X".
// Each outlet-day is then also tagged with whether it is one of the 46 HQ outlets.
const myScope = { check: (raw: unknown) => (/^US Pizza\s*-\s/i.test(String(raw ?? "")) ? ({ ok: false, reason: "not-hq" } as const) : ({ ok: true, key: normName(raw), name: String(raw).trim() } as const)) };

// <receipt folder> may be several folders separated by ";" (the zip has a nested "Receipt " folder with different files of the same names).
const files = dir.split(";").flatMap((d, k) => fs.readdirSync(d).filter((f) => /\.xlsx$/i.test(f)).sort().map((f) => `${k}/${f}`));
const dirs = dir.split(";");
const perFile: Record<string, unknown>[] = [];
const month = (d: string) => d.slice(0, 7);

type Agg = { u: number; n: number; outlets: Set<string> };
const aggMY = new Map<string, Agg>(); // "sku|month"
const aggHQ = new Map<string, Agg>();
const aggNameMY = new Map<string, Agg>(); // "item name|month": the receipt SKUs differ from the reference SKUs, so the parity is also tried by name
const aggNameHQ = new Map<string, Agg>();
const billsMY = new Map<string, number>(); // month -> bills
const billsHQ = new Map<string, number>();
const names = new Map<string, Set<string>>();
const pairsAll = new Map<string, number>();
const pairsPaid = new Map<string, number>();
const itemBills = new Map<string, number>(); // sku -> bills (all lines)
const itemBillsPaid = new Map<string, number>();
let billTotal = 0;
const seenBill = new Map<string, string>(); // "outlet|date|bill" -> file
const dupBills: { bill: string; a: string; b: string }[] = [];
const outletDayFiles = new Map<string, string[]>();
const skippedAll = new Map<string, number>();
const t0 = Date.now();

const bump = (m: Map<string, Agg>, k: string, u: number, n: number, outlet: string) => {
  const a = m.get(k) ?? { u: 0, n: 0, outlets: new Set<string>() };
  a.u += u; a.n += n; a.outlets.add(outlet);
  m.set(k, a);
};

files.forEach((f, i) => {
  const wb = XLSX.read(fs.readFileSync(path.join(dirs[+f.split("/")[0]], f.slice(f.indexOf("/") + 1))), { type: "buffer", dense: true });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }) as unknown[][];
  const r = parseItemSales(rows, { scope: myScope, keepBills: true });
  perFile.push({
    file: f, ok: r.ok, error: r.error, lines: r.parsed.lines, net: r.parsed.net, qty: r.parsed.qty, gNet: r.grand?.net, gQty: r.grand?.qty,
    ties: r.tiesToGrand, billMismatches: r.billMismatches.length, orphan: r.orphanLines, unclosed: r.unclosedBill, clashes: r.nameClashes.length,
    from: r.dateFrom, to: r.dateTo, outletDays: r.days.length, filters: r.filters,
  });
  if (!r.ok) return;
  for (const s of r.skipped) skippedAll.set(s.name, (skippedAll.get(s.name) ?? 0) + s.lines);
  for (const [sku, nm] of Object.entries(r.names)) { if (!names.has(sku)) names.set(sku, new Set()); names.get(sku)!.add(nm); }
  for (const c of r.nameClashes) for (const nm of c.names) names.get(c.sku)!.add(nm);
  for (const d of r.days) {
    const hq = HQ.check(d.name).ok;
    const m = month(d.date);
    const od = `${d.key}|${d.date}`;
    outletDayFiles.set(od, [...(outletDayFiles.get(od) ?? []), f]);
    for (const [sku, [u, n]] of Object.entries(d.items)) {
      bump(aggMY, `${sku}|${m}`, u, n, d.key);
      bump(aggNameMY, `${r.names[sku] ?? sku}|${m}`, u, n, d.key);
      if (hq) { bump(aggHQ, `${sku}|${m}`, u, n, d.key); bump(aggNameHQ, `${r.names[sku] ?? sku}|${m}`, u, n, d.key); }
    }
    for (const b of d.billList as Bill[]) {
      const id = `${od}|${b.no}`;
      const prev = seenBill.get(id);
      // A bill cut between two files (its lines continue in the next file, both parts have a Subtotal row) shows up in both: count it once.
      if (prev && prev !== f) { dupBills.push({ bill: id, a: prev, b: f }); seenBill.set(id, f); continue; }
      seenBill.set(id, f);
      billTotal++;
      billsMY.set(m, (billsMY.get(m) ?? 0) + 1);
      if (hq) billsHQ.set(m, (billsHQ.get(m) ?? 0) + 1);
      for (const s of b.all) itemBills.set(s, (itemBills.get(s) ?? 0) + 1);
      for (const s of b.paid) itemBillsPaid.set(s, (itemBillsPaid.get(s) ?? 0) + 1);
    }
    countPairs(d.billList as Bill[], false, pairsAll);
    countPairs(d.billList as Bill[], true, pairsPaid);
    d.billList = undefined; // free the memory
  }
  if ((i + 1) % 25 === 0) console.log(`${i + 1}/${files.length} files, ${((Date.now() - t0) / 1000).toFixed(0)} s, pairs ${pairsAll.size}`);
});

// ---- Gate 0 checks
const bad = perFile.filter((p) => !p.ok || !p.ties || (p.billMismatches as number) > 0 || (p.orphan as number) > 0 || p.unclosed);
const filters = new Map<string, number>();
for (const p of perFile) filters.set(String(p.filters).replace(/\d+\/\d+\/\d{4}/g, "d"), (filters.get(String(p.filters).replace(/\d+\/\d+\/\d{4}/g, "d")) ?? 0) + 1);

// 2. parity with item-sales.json
const ref = JSON.parse(fs.readFileSync(path.join(refDir, "item-sales.json"), "utf8"));
const months: string[] = ref.months;
const parity = (agg: Map<string, Agg>, by: "sku" | "name") => {
  let items = 0, same = 0, diffU = 0, diffN = 0;
  const examples: unknown[] = [];
  const missingInRef: string[] = [];
  const refSkus = new Set<string>(ref.items.map((x: { sku: string; name: string }) => (by === "sku" ? x.sku : x.name)));
  for (const it of ref.items as { sku: string; name: string; u: number[]; n: number[]; o: number[] }[]) {
    items++;
    let ok = true;
    months.forEach((m, mi) => {
      const a = agg.get(`${by === "sku" ? it.sku : it.name}|${m}`);
      const u = a?.u ?? 0, n = a?.n ?? 0;
      if (Math.abs(u - it.u[mi]) > 0.5) { diffU++; ok = false; }
      if (Math.abs(n - it.n[mi]) > 0.05) { diffN++; ok = false; }
      if (!ok && examples.length < 12) examples.push({ sku: it.sku, name: it.name, month: m, fileU: u, refU: it.u[mi], fileN: Math.round(n * 100) / 100, refN: it.n[mi], fileOutlets: a?.outlets.size ?? 0, refOutlets: it.o[mi] });
    });
    if (ok) same++;
  }
  for (const k of agg.keys()) { const sku = k.split("|")[0]; if (!refSkus.has(sku) && !missingInRef.includes(sku) && missingInRef.length < 30) missingInRef.push(sku); }
  const sum = (sel: (m: string) => { u: number; n: number }) => months.reduce((t, m) => { const x = sel(m); return { u: t.u + x.u, n: t.n + x.n }; }, { u: 0, n: 0 });
  const fileTot = sum((m) => { let u = 0, n = 0; for (const [k, a] of agg) if (k.endsWith("|" + m)) { u += a.u; n += a.n; } return { u, n }; });
  const refTot = sum((m) => { const mi = months.indexOf(m); let u = 0, n = 0; for (const it of ref.items) { u += it.u[mi]; n += it.n[mi]; } return { u, n }; });
  return { refItems: items, itemsMatching: same, monthCellsDifferingUnits: diffU, monthCellsDifferingNet: diffN, examples, skusInFilesButNotInRef: missingInRef, fileTotal: fileTot, refTotal: refTot };
};

// 3 and 4. baskets: top partners, all lines against paid lines only
const baskets = JSON.parse(fs.readFileSync(path.join(refDir, "item-baskets.json"), "utf8"));
const nameOf = (sku: string) => [...(names.get(sku) ?? [])][0] ?? sku;
const skusOfName = new Map<string, string[]>();
for (const [sku, set] of names) for (const nm of set) skusOfName.set(nm, [...(skusOfName.get(nm) ?? []), sku]);
const partnersOf = (pairs: Map<string, number>, skus: string[], top: number) => {
  const byName = new Map<string, number>();
  const mine = new Set(skus);
  for (const [k, c] of pairs) {
    const [a, b] = k.split("\u0000");
    const other = mine.has(a) ? b : mine.has(b) ? a : "";
    if (!other || mine.has(other)) continue;
    const nm = nameOf(other);
    byName.set(nm, (byName.get(nm) ?? 0) + c);
  }
  return [...byName.entries()].sort((x, y) => y[1] - x[1]).slice(0, top);
};
const topItems = Object.entries(baskets.items as Record<string, { b: number; p: [string, number, number][] }>).sort((x, y) => y[1].b - x[1].b).slice(0, 20);
const basketRows = topItems.map(([name, v]) => {
  const skus = skusOfName.get(name) ?? [];
  const refTop = v.p.slice(0, 5).map((p) => p[0]);
  const all = partnersOf(pairsAll, skus, 5).map((p) => p[0]);
  const paid = partnersOf(pairsPaid, skus, 5).map((p) => p[0]);
  const hit = (list: string[]) => list.filter((x) => refTop.includes(x)).length;
  return { name, skus: skus.length, refBills: v.b, refTop, allTop: all, paidTop: paid, allMatches: hit(all), paidMatches: hit(paid) };
});

const billsByMonth = (m: Map<string, number>) => months.map((mo, i) => ({ month: mo, file: m.get(mo) ?? 0, ref: baskets.billsByMonth[i] }));
const result = {
  generated: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), files: files.length,
  gate1_tieToGrandTotal: { filesOk: perFile.length - bad.length, filesBad: bad.length, bad: bad.slice(0, 30) },
  filterTexts: [...filters.entries()],
  parity_MalaysiaAll_bySku: parity(aggMY, "sku"), parity_MalaysiaAll_byName: parity(aggNameMY, "name"), parity_HQ46_byName: parity(aggNameHQ, "name"),
  billsByMonth_MalaysiaAll: billsByMonth(billsMY), billsByMonth_HQ46: billsByMonth(billsHQ), billsTotalCounted: billTotal, billsRef: baskets.bills,
  baskets: basketRows, avgTop5MatchAll: basketRows.reduce((t, r) => t + r.allMatches, 0) / basketRows.length, avgTop5MatchPaid: basketRows.reduce((t, r) => t + r.paidMatches, 0) / basketRows.length,
  pairs: { all: pairsAll.size, paid: pairsPaid.size },
  billsInTwoFiles: { count: dupBills.length, examples: dupBills.slice(0, 20) },
  outletDaysInTwoFiles: [...outletDayFiles.values()].filter((l) => new Set(l).size > 1).length,
  skippedOutlets: [...skippedAll.entries()].sort((a, b) => b[1] - a[1]),
  skusWithTwoNames: [...names.entries()].filter(([, s]) => s.size > 1).map(([sku, s]) => ({ sku, names: [...s] })).slice(0, 40),
  perFile,
};
fs.writeFileSync(outFile, JSON.stringify(result, null, 1));
console.log("done", result.seconds, "s ->", outFile);
console.log("tie:", result.gate1_tieToGrandTotal.filesOk, "ok,", result.gate1_tieToGrandTotal.filesBad, "bad");
for (const k of ["parity_MalaysiaAll_bySku", "parity_MalaysiaAll_byName", "parity_HQ46_byName"] as const) console.log(k, JSON.stringify({ ...result[k], examples: undefined, skusInFilesButNotInRef: result[k].skusInFilesButNotInRef.length }));
console.log("bills in two files:", dupBills.length, "| baskets top5 match all/paid:", result.avgTop5MatchAll, result.avgTop5MatchPaid);
