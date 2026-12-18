import * as XLSX from 'xlsx';
import type { Day, Item, Mv, Store } from './types';
import { S, num, norm, clean, titl } from './calc';
import { aliasTarget } from './outlet-aliases';
import { HQ } from './hq-outlets';
import { reasonText, type ScopeReason } from './outlet-scope';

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

const rowsOfSheet = (wb: XLSX.WorkBook, name: string): Row[] =>
  XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null }) as Row[];
export const rowsOf = (wb: XLSX.WorkBook): Row[] => rowsOfSheet(wb, wb.SheetNames[0]);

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

// Names in a file that are not one of the 46 HQ outlets (MFM storages, test storages, closed outlets) are not kept. They are counted here
// so the person who uploaded the file can be told which ones were left out. takeSkipped gives the list since the last call and clears it.
const skipped = new Map<string, { reason: ScopeReason; count: number }>();
export function takeSkipped(): { name: string; reason: string; count: number }[] {
  const out = [...skipped.entries()].map(([name, v]) => ({ name, reason: reasonText(v.reason), count: v.count }));
  skipped.clear();
  return out;
}

// Only a POSTED count is a count. A cancelled (or any other not posted) document is skipped, so it never makes a day "counted" and never
// becomes the closing count of a day. The documents are listed here by status, each once even if the file shows it on two sheets, so the
// person who uploaded the file can be told. A file with no Status at all (an older export) is read as before. takeNotPosted clears the list.
const notPosted = new Map<string, Set<string>>();
const isPosted = (status: string) => status === '' || status.toUpperCase() === 'POSTED';
function noteNotPosted(status: string, doc: string) {
  const s = status.toUpperCase();
  if (!notPosted.has(s)) notPosted.set(s, new Set());
  notPosted.get(s)!.add(doc);
}
export function takeNotPosted(): { status: string; count: number }[] {
  const out = [...notPosted.entries()].map(([status, docs]) => ({ status, count: docs.size }));
  notPosted.clear();
  return out;
}
/** "3 cancelled documents, 1 draft document" */
export const notPostedText = (list: { status: string; count: number }[]) =>
  list.map((x) => `${x.count} ${x.status.toLowerCase()} document${x.count === 1 ? '' : 's'}`).join(', ');

export function ensure(store: Store, key: string, disp: unknown, date: string): Day {
  const check = HQ.check(disp);
  if (!check.ok) {
    // A day that is not kept: the caller can fill it in as usual, but it never reaches the store. Its key is not in the store either.
    const name = S(disp).trim() || '(no name)';
    const was = skipped.get(name);
    skipped.set(name, { reason: check.reason, count: (was?.count ?? 0) + 1 });
    return { ok: norm(disp), outlet: clean(disp), date, items: null, counts: {}, sales: null, mv: null, sample: false };
  }
  if (!store[key]) store[key] = { ok: norm(disp), outlet: aliasTarget(disp) ?? clean(disp), date, items: null, counts: {}, sales: null, mv: null, sample: false };
  const d = store[key];
  // A short copy of a day (day_slim) has no `counts`. A file read against it must not crash: the upload first reads the files against the
  // short days only to learn which days they touch, loads those days in full, and then reads the files again for real.
  if (!d.counts) d.counts = {};
  return d;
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

  // A sheet can also hold several documents one under the other ("(1 of 2)", "(2 of 2)"). Each starts at its own "Document No." line and is
  // read on its own, with its own status, number, date and items, so a cancelled document above a posted one cannot hide it or lend it items.
  const starts = R.flatMap((row, i) => (S((row || [])[0]) === 'Document No.' ? [i] : []));
  if (starts.length < 2) return ingestCountDocument(store, R);
  const keys = new Set<string>();
  starts.forEach((start, n) => {
    for (const key of ingestCountDocument(store, R.slice(start, starts[n + 1] ?? R.length))) keys.add(key);
  });
  return [...keys];
}

// One count document: the header block (document number, date, status, branch), then its item table.
function ingestCountDocument(store: Store, R: Row[]): string[] {
  const meta: { doc?: string; date?: string; branch?: string; status?: string } = {};
  let hi = -1;
  for (let i = 0; i < R.length; i++) {
    const k = S(R[i][0]);
    if (k === 'Document No.') meta.doc = S(R[i][1]);
    else if (k === 'Document Date') meta.date = dateOf(R[i][1]);
    else if (k === 'Branch Name') meta.branch = S(R[i][1]);
    else if (k === 'Status') meta.status = S(R[i][1]);
    else if (k === 'No.') { hi = i; break; }
  }
  if (!meta.branch || hi < 0) return [];
  const status = meta.status || '';
  if (!isPosted(status)) { noteNotPosted(status, meta.doc || ''); return []; }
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
  return store[key] ? [key] : []; // a store that is not an HQ outlet is not kept
}

// A stock count workbook can hold one sheet for each day (an export of a week of counts for one outlet). Every sheet is read, not only the
// first, so no day is left out. A sheet that is not a count (a summary page) gives no days and is ignored.
export function ingestCountWorkbook(store: Store, wb: XLSX.WorkBook): string[] {
  const keys = new Set<string>();
  for (const name of wb.SheetNames) {
    for (const key of ingestCount(store, rowsOfSheet(wb, name))) keys.add(key);
  }
  return [...keys];
}

// The flat "All Items" stock-count sheet: one row per item, with the document, branch and date as columns, covering
// many outlets and days (a week of counts) in one file. Columns are found by name, so a reordered export still reads.
function ingestCountFlat(store: Store, R: Row[], hr: number): string[] {
  const H = (R[hr] || []).map(S);
  const col = (name: string) => H.indexOf(name);
  const cDoc = col('Document No.'), cDate = col('Document Date'), cBranch = col('Branch Name'), cStatus = col('Status');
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
    const status = cStatus >= 0 ? S(row[cStatus]) : '';
    if (!isPosted(status)) { noteNotPosted(status, doc); continue; } // a cancelled document is not a count
    const key = norm(branch) + '|' + date;
    const d = ensure(store, key, branch, date);
    if (!store[key]) continue; // not an HQ outlet, so not kept
    if (!reset.has(key + '\u0000' + doc)) { d.counts[doc] = { doc, items: [] }; reset.add(key + '\u0000' + doc); }
    addCountItem(d, doc, { code, name: titl(row[cDesc]), cat: S(row[cCat]), sys: num(row[cSys]), uom: S(row[cUom]), phys: num(row[cPhys]), varq: cVarq >= 0 ? num(row[cVarq]) : 0, varrm: cVarrm >= 0 ? num(row[cVarrm]) : 0 });
    days.add(key);
  }
  for (const key of days) finishCounts(store[key]);
  return [...days];
}

export function ingestMovement(store: Store, R: Row[]): string[] {
  // Columns are found by name on the header row, so both the raw Codemax export (outlet in "Storage") and a cleaned
  // export with its own order ("Outlet", one "Inventory UOM", ISO dates) read the same. Each outlet-day is built fresh
  // and then replaces the day's mv, so re-uploading the same file does not double the in/out numbers or the events.
  const hr = R.findIndex((row) => {
    const c = (row || []).map(S);
    return c.includes('Item Code') && (c.includes('Qty IN') || c.includes('Movement Date'));
  });
  if (hr < 0) return [];
  const H = (R[hr] || []).map(S);
  const find = (...names: string[]) => { for (const n of names) { const i = H.indexOf(n); if (i >= 0) return i; } return -1; };
  const cDate = find('Movement Date', 'Date');
  const cOutlet = find('Outlet', 'Storage', 'Branch Name');
  const cCode = find('Item Code');
  const cName = find('Item Name', 'Description');
  const cIn = find('Qty IN');
  const cOut = find('Qty OUT');
  const cCost = find('Inventory Cost');
  const cInU = find('IN UOM');
  const cOutU = find('OUT UOM');
  const cInvU = find('Inventory UOM');
  const cRem = find('Remarks');
  if (cCode < 0 || cOutlet < 0 || cDate < 0 || cIn < 0 || cOut < 0) return [];
  const fresh = new Map<string, { disp: unknown; date: string; mv: Record<string, Mv> }>();
  for (let i = hr + 1; i < R.length; i++) {
    const row = R[i];
    if (!row) continue;
    const code = S(row[cCode]);
    if (!code.startsWith('USRW')) continue;
    const date = cellDate(row[cDate]);
    const outlet = row[cOutlet];
    if (!date || !S(outlet)) continue;
    const key = norm(outlet) + '|' + date;
    let f = fresh.get(key);
    if (!f) { f = { disp: outlet, date, mv: {} }; fresh.set(key, f); }
    const m = f.mv[code] || (f.mv[code] = { code, name: titl(row[cName]), in: 0, outPos: 0, cost: 0, events: [] });
    const qin = num(row[cIn]), qout = num(row[cOut]), rem = cRem >= 0 ? S(row[cRem]) : '';
    m.in += qin;
    if (!m.cost && cCost >= 0) { const c = num(row[cCost]); if (c > 0) m.cost = c; }
    if (rem.startsWith('(POS ADJUSTMENT)')) m.outPos += qout;
    else {
      const uom = qin > 0 ? cInU : cOutU;
      const u = uom >= 0 ? S(row[uom]) : cInvU >= 0 ? S(row[cInvU]) : '';
      m.events.push({ t: timeOf(row[cDate]), in: qin, out: qout, r: rem, u });
    }
  }
  const keys: string[] = [];
  for (const [key, f] of fresh) {
    ensure(store, key, f.disp, f.date).mv = f.mv; // replace, so a re-upload does not stack on top of the old numbers
    if (store[key]) keys.push(key);
  }
  return keys;
}

// A date cell as dd/mm/yyyy: an Excel serial, an ISO yyyy-mm-dd(…) string, or already a dd/mm/yyyy string.
function cellDate(v: unknown): string {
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
    const date = cellDate(r[2]);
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
    if (store[key]) keys.push(key);
  }
  return keys;
}
