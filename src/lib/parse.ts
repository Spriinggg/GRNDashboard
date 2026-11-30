import * as XLSX from 'xlsx';
import type { Day, Item, Mv, Store } from './types';
import { S, num, norm, clean, titl } from './calc';

type Row = unknown[];
// Keys that come from uploaded files must never reach Object.prototype.
export const unsafe = (k: string) => k === '__proto__' || k === 'constructor' || k === 'prototype';
const docNum = (d: string) => {
  const m = S(d).match(/(\d+)\s*$/);
  return m ? parseInt(m[1]) : 0;
};

export function dateOf(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'number') {
    const o = XLSX.SSF.parse_date_code(v);
    if (o) return String(o.d).padStart(2, '0') + '/' + String(o.m).padStart(2, '0') + '/' + o.y;
  }
  return S(v).split(' ')[0];
}
export function timeOf(v: unknown): string {
  if (typeof v === 'number') {
    const o = XLSX.SSF.parse_date_code(v);
    if (o) {
      let h = o.H;
      const ap = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return h + ':' + String(o.M).padStart(2, '0') + ' ' + ap;
    }
  }
  return S(v).split(' ').slice(1).join(' ');
}

export const rowsOf = (wb: XLSX.WorkBook): Row[] =>
  XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }) as Row[];

export function detect(wb: XLSX.WorkBook): 'movement' | 'stockcount' | 'sales' | 'apporders' | 'checklist' | null {
  const first = wb.SheetNames[0] || '';
  if (/MVMT|MOVEMENT/i.test(first)) return 'movement';
  const R = rowsOf(wb);
  for (const row of R.slice(0, 16)) {
    const j = (row || []).map(S).join(' ');
    if (/Order ID/i.test(j) && /Grand Total/i.test(j) && /Outlet Name/i.test(j)) return 'apporders';
    if (/Opening Checklist|Closing Checklist|MY OPS|Network:/i.test(j)) return 'checklist';
    if (/Movement Date/i.test(j)) return 'movement';
    if (/Document No\./i.test(j) || /Stock Count/i.test(j)) return 'stockcount';
    if (/Product Sales/i.test(j)) return 'sales';
  }
  return null;
}

export function ensure(store: Store, key: string, disp: unknown, date: string): Day {
  if (!store[key]) store[key] = { ok: norm(disp), outlet: clean(disp), date, items: null, counts: {}, sales: null, mv: null, sample: false };
  return store[key];
}

/* Each ingest function mutates the draft store and returns the keys it touched. */
// One stock-count row from the flat "All Items" sheet into the day's counts. Used by both readers.
function addCountItem(d: Day, doc: string, it: Item) {
  (d.counts[doc] = d.counts[doc] || { doc, items: [] }).items.push(it);
}
function finishCounts(d: Day) {
  const sorted = Object.values(d.counts).sort((a, b) => docNum(a.doc) - docNum(b.doc));
  d.items = sorted[sorted.length - 1].items;
  d.openDoc = sorted[0].doc;
  d.closeDoc = sorted[sorted.length - 1].doc;
  d.nCounts = sorted.length;
}

export function ingestCount(store: Store, R: Row[]): string[] {
  // A week of counts is exported as one flat "All Items" sheet: every row is an item, and the branch, date and
  // document number are columns rather than a header block. Spot it by a header row that carries both labels.
  const hr = R.findIndex((row) => {
    const cells = (row || []).map(S);
    return cells.includes('Item Code') && cells.includes('Branch Name');
  });
  if (hr >= 0) return ingestCountFlat(store, R, hr);

  const meta: { doc?: string; date?: string; branch?: string } = {};
  let hi = -1;
  for (let i = 0; i < R.length; i++) {
    const k = S(R[i][0]);
    if (k === 'Document No.') meta.doc = S(R[i][1]);
    else if (k === 'Document Date') meta.date = dateOf(R[i][1]);
    else if (k === 'Branch Name') meta.branch = S(R[i][1]);
    else if (k === 'No.') { hi = i; break; }
  }
  if (!meta.branch || hi < 0) return [];
  const items: Item[] = [];
  for (let i = hi + 1; i < R.length; i++) {
    const code = S(R[i][1]);
    if (!code.startsWith('USRW')) continue;
    items.push({ code, name: titl(R[i][2]), cat: S(R[i][3]), sys: num(R[i][5]), uom: S(R[i][6]), phys: num(R[i][7]), varq: num(R[i][10]), varrm: num(R[i][13]) });
  }
  const date = meta.date || '';
  const key = norm(meta.branch) + '|' + date;
  const d = ensure(store, key, meta.branch, date);
  if (unsafe(meta.doc || '')) return [];
  d.counts[meta.doc || ''] = { doc: meta.doc || '', items };
  finishCounts(d);
  return [key];
}

// The flat "All Items" stock-count sheet: one row per item, with the document, branch and date as columns, covering
// many outlets and days (a week of counts) in one file. Columns are found by name, so a reordered export still reads.
function ingestCountFlat(store: Store, R: Row[], hr: number): string[] {
  const H = (R[hr] || []).map(S);
  const col = (name: string) => H.indexOf(name);
  const cDoc = col('Document No.'), cDate = col('Document Date'), cBranch = col('Branch Name');
  const cCode = col('Item Code'), cDesc = col('Description'), cCat = col('Category');
  const cSys = col('Inventory Balance'), cUom = col('Inventory Balance UOM'), cPhys = col('Count Quantity');
  const cVarq = col('Variance (Quantity)'), cVarrm = col('Variance Value (RM)');
  if (cBranch < 0 || cDate < 0 || cCode < 0) return [];
  const days = new Set<string>();   // outlet-day keys this file touched
  const reset = new Set<string>();  // "key|doc" already cleared once in this file, so a re-upload does not double
  for (let i = hr + 1; i < R.length; i++) {
    const row = R[i];
    if (!row) continue;
    const code = S(row[cCode]);
    if (!code.startsWith('USRW')) continue;
    const branch = S(row[cBranch]);
    const date = dateOf(row[cDate]);
    const doc = S(row[cDoc]);
    if (!branch || !date || unsafe(doc)) continue;
    const key = norm(branch) + '|' + date;
    const d = ensure(store, key, branch, date);
    if (!reset.has(key + '\u0000' + doc)) { d.counts[doc] = { doc, items: [] }; reset.add(key + '\u0000' + doc); }
    addCountItem(d, doc, { code, name: titl(row[cDesc]), cat: S(row[cCat]), sys: num(row[cSys]), uom: S(row[cUom]), phys: num(row[cPhys]), varq: cVarq >= 0 ? num(row[cVarq]) : 0, varrm: cVarrm >= 0 ? num(row[cVarrm]) : 0 });
    days.add(key);
  }
  for (const key of days) finishCounts(store[key]);
  return [...days];
}

export function ingestMovement(store: Store, R: Row[]): string[] {
  // Build each outlet-day's movement fresh from this file's rows, then replace the day's mv.
  // Re-uploading the same file then gives the same result instead of doubling in/out and events.
  const fresh = new Map<string, { disp: unknown; date: string; mv: Record<string, Mv> }>();
  for (let i = 1; i < R.length; i++) {
    const row = R[i];
    if (!row) continue;
    const code = S(row[1]);
    if (!code.startsWith('USRW')) continue;
    const date = dateOf(row[0]);
    const key = norm(row[4]) + '|' + date;
    let f = fresh.get(key);
    if (!f) { f = { disp: row[4], date, mv: {} }; fresh.set(key, f); }
    const m = f.mv[code] || (f.mv[code] = { code, name: titl(row[2]), in: 0, outPos: 0, cost: 0, events: [] });
    const qin = num(row[9]), qout = num(row[11]), rem = S(row[14]);
    m.in += qin;
    if (!m.cost) { const c = num(row[7]); if (c > 0) m.cost = c; }
    if (rem.startsWith('(POS ADJUSTMENT)')) m.outPos += qout;
    else m.events.push({ t: timeOf(row[0]), in: qin, out: qout, r: rem, u: qin > 0 ? S(row[10]) : S(row[12]) });
  }
  const keys: string[] = [];
  for (const [key, f] of fresh) {
    const d = ensure(store, key, f.disp, f.date);
    d.mv = f.mv; // replace, so a re-upload does not stack on top of the old numbers
    keys.push(key);
  }
  return keys;
}

// A sales row's business date: an Excel serial, an ISO yyyy-mm-dd(…) string, or a dd/mm/yyyy string.
function salesDate(v: unknown): string {
  if (typeof v === 'number') return dateOf(v);
  const s = S(v);
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  m = s.match(/^(\d{2}\/\d{2}\/\d{4})/);
  if (m) return m[1];
  return '';
}

export function ingestSales(store: Store, R: Row[]): string[] {
  // Net sales, pizzas and units for each outlet and day. The day is read from each item's own date rows, so a file that
  // spans several days (or several outlets) splits correctly; the per-item "Subtotal" rows are skipped, not added again.
  let outlet: string | null = null;
  let item: { p: string; n: string } | null = null;
  type Acc = { disp: string; date: string; s: { pizzas: number; units: number; net: number } };
  const by = new Map<string, Acc>();
  for (const r of R) {
    const c0 = S(r[0]), c1 = S(r[1]);
    const mo = c0.match(/^Outlet:\s*(\S+)-(.*)/);
    const mi = c1.match(/^Item:\s*([A-Z0-9]+)-(.*)/);
    if (mo) { outlet = mo[2].trim(); continue; }
    if (mi) { item = { p: mi[1], n: mi[2].trim() }; continue; }
    if (S(r[2]) === 'Subtotal') { item = null; continue; }
    if (!item || !outlet || unsafe(outlet)) continue;
    const date = salesDate(r[2]);
    if (!date) continue;
    const key = norm(outlet) + '|' + date;
    let acc = by.get(key);
    if (!acc) { acc = { disp: outlet, date, s: { pizzas: 0, units: 0, net: 0 } }; by.set(key, acc); }
    const q = num(r[8]);
    acc.s.net += num(r[5]);
    if (item.p.startsWith('ZA')) {
      acc.s.units += q;
      if (/personal|regular|large/i.test(item.n)) acc.s.pizzas += q;
    }
  }
  const keys: string[] = [];
  for (const [key, acc] of by) {
    ensure(store, key, acc.disp, acc.date).sales = acc.s; // replace the day's sales, so a re-upload does not double
    keys.push(key);
  }
  return keys;
}
