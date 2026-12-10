import type { Checklist, ChecklistStatus, Grn, Store } from './types';
import { S, num, norm } from './calc';
import { dateOf, ensure, unsafe } from './parse';

type Row = unknown[];

/* ---------- app orders (US Pizza app channel) ---------- */
export function ingestAppOrders(store: Store, R: Row[]): string[] {
  let hi = -1;
  for (let i = 0; i < R.length; i++) {
    const j = (R[i] || []).map(S).join('|');
    if (/Order ID/i.test(j) && /Outlet Name/i.test(j)) {
      hi = i;
      break;
    }
  }
  if (hi < 0) return [];
  const H = R[hi].map(S);
  const ci = (n: string) => H.findIndex((x) => x.toLowerCase() === n.toLowerCase());
  const cOut = ci('Outlet Name'), cSub = ci('Subtotal (RM)'), cGrand = ci('Grand Total (RM)'), cPay = ci('Payment Status'), cDate = ci('Order Date');
  if (cOut < 0 || cDate < 0) return [];
  // Sum this file's app orders per outlet-day fresh, then replace the day's app figures.
  // Re-uploading the same file then gives the same totals instead of doubling them.
  const fresh = new Map<string, { disp: string; date: string; app: number; orders: number }>();
  for (let i = hi + 1; i < R.length; i++) {
    const row = R[i];
    if (!row) continue;
    const pay = S(row[cPay]);
    if (pay && pay.toLowerCase() !== 'paid') continue;
    const dv = row[cDate];
    let date = '';
    if (typeof dv === 'number') date = dateOf(dv);
    else {
      const dp = S(dv).slice(0, 10).split('-');
      if (dp.length === 3) date = dp[2] + '/' + dp[1] + '/' + dp[0];
    }
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(date)) continue;
    const outlet = S(row[cOut]);
    if (!outlet) continue;
    const disp = outlet.replace(/us pizza\s*-?\s*/i, '').trim() || outlet;
    const key = norm(outlet) + '|' + date;
    let f = fresh.get(key);
    if (!f) { f = { disp, date, app: 0, orders: 0 }; fresh.set(key, f); }
    f.app += cSub >= 0 ? num(row[cSub]) : num(row[cGrand]);
    f.orders += 1;
  }
  const keys: string[] = [];
  for (const [key, f] of fresh) {
    const d = ensure(store, key, f.disp, f.date);
    const ch = (d.channels = d.channels || {});
    ch.app = f.app;          // replace, not add on top of a previous upload
    ch.appOrders = f.orders;
    if (store[key]) keys.push(key); // a store that is not an HQ outlet is not kept
  }
  return keys;
}

/* ---------- Treeams checklist compliance ---------- */
const clShort = (n: string) =>
  /opening/i.test(n) ? 'Opening' : /closing/i.test(n) ? 'Closing' : /cash/i.test(n) ? 'Cash' : /manager|objective|hourly/i.test(n) ? 'Manager' : S(n).replace(/^MY OPS - /i, '').slice(0, 14);

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// The day heading of a Treeams block, "01 Nov 2026", as YYYY-MM-DD (null when it is not a date).
const clDay = (v: unknown): string | null => {
  const m = S(v).match(/^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\s+(\d{4})$/);
  const mi = m ? MON.indexOf(m[2].toLowerCase()) : -1;
  return m && mi >= 0 ? `${m[3]}-${String(mi + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};
const CL_STATUS: ChecklistStatus[] = ['O', 'P', 'C', 'X'];

// Mutates the checklist; returns true when any day was read.
// Every day is 4 columns, one marked 1 for the checklist: Open, In Progress, Completed, Closed. Only Completed is done.
// Days are merged into what is stored by date, so a second month adds to the first and the same file twice changes nothing.
export function ingestChecklist(cl: Checklist, R: Row[]): boolean {
  const fresh: Record<string, Record<string, Record<string, ChecklistStatus>>> = {};
  let o: string | null = null;
  let cols: { c: number; day: string }[] = [];
  let any = false;
  for (const row of R) {
    if (!row) continue;
    const a = S(row[0]);
    const nm = a.match(/^Network:\s*(.+)/);
    if (nm) {
      o = nm[1].trim();
      cols = [];
      for (let c = 1; c < row.length; c++) {
        const day = clDay(row[c]);
        if (day) cols.push({ c, day });
      }
      continue;
    }
    if (o && a && !unsafe(o)) {
      const s = clShort(a);
      if (unsafe(s)) continue;
      const days = ((fresh[o] = fresh[o] || {})[s] = fresh[o][s] || {});
      for (const { c, day } of cols) {
        const at = [0, 1, 2, 3].find((k) => num(row[c + k]) > 0);
        if (at === undefined) continue;
        days[day] = CL_STATUS[at];
        any = true;
      }
    }
  }
  for (const outlet of Object.keys(fresh)) {
    if (unsafe(outlet)) continue;
    const ob = (cl[outlet] = cl[outlet] || {});
    for (const sec of Object.keys(fresh[outlet])) {
      const days = { ...(ob[sec]?.days ?? {}), ...fresh[outlet][sec] };
      const all = Object.values(days);
      ob[sec] = { done: all.filter((x) => x === 'C').length, exp: all.length, days };
    }
  }
  return any;
}

/* ---------- GRN pdf ---------- */
type PdfItem = { str: string; transform: number[] };

/** One page of a GRN PDF: all of its text, and the same strings grouped by column (x position). */
export type GrnPage = { strs: string[]; groups: string[][] };

const GRN_MONTHS: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const grnDateOf = (blob: string) => {
  const dm = blob.match(/(\d{2})-([A-Za-z]{3})-(\d{4})/);
  return dm ? dm[1] + '/' + (GRN_MONTHS[dm[2].toLowerCase()] || '00') + '/' + dm[3] : '';
};
const grnStorageOf = (blob: string) => ((blob.match(/([A-Z][A-Za-z0-9 ]*\[RM\])/) || [])[1] || '').trim();

// The item rows of one page: a column that holds an item code and a quantity with its unit.
function grnItemsOf(groups: string[][]): Grn['items'] {
  const items: Grn['items'] = [];
  for (const strs of groups) {
    const code = strs.find((x) => /^USRW\d+$/.test(x));
    let qm: RegExpMatchArray | null = null;
    for (const x of strs) {
      const m = x.match(/^(\d+(?:\.\d+)?)\s+([A-Z]{1,6})$/);
      if (m) {
        qm = m;
        break;
      }
    }
    if (code && qm) {
      const desc = strs.find((x) => x.length > 8 && !/^USRW/.test(x) && !/^\d/.test(x) && !/^(ACCEPTED|REJECTED|PENDING)$/.test(x)) || '';
      items.push({ code, desc, qty: parseFloat(qm[1]), uom: qm[2] });
    }
  }
  return items;
}

// One PDF can hold several GRNs (the delivery plus a small top-up, say). A GRN starts on the page that carries its number and
// runs over the pages after it that carry none, so each GRN gets its own items. A page that repeats the number already open
// is a continuation, not a new GRN. `warnings` lists what the reader could not be sure of, so it is never skipped silently.
export function grnsFromPages(pages: GrnPage[]): { grns: Grn[]; warnings: string[] } {
  const whole = pages.map((p) => p.strs.join('\n')).join('\n');
  const docDate = grnDateOf(whole);
  const docStorage = grnStorageOf(whole);
  const list: { g: Grn; codes: number }[] = [];
  const warnings: string[] = [];
  let cur: { g: Grn; codes: number } | undefined;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const blob = p.strs.join('\n');
    const nos = [...new Set(blob.match(/GRN\/\d+\/\d+/g) ?? [])];
    const continues = !!cur && cur.g.no !== '' && nos.length === 1 && nos[0] === cur.g.no;
    if (!cur || (nos.length > 0 && !continues)) {
      cur = { g: { no: nos[0] ?? '', storage: grnStorageOf(blob) || docStorage, date: grnDateOf(blob) || docDate, items: [] }, codes: 0 };
      list.push(cur);
      if (nos.length > 1) warnings.push(`Page ${i + 1} carries ${nos.length} GRN numbers (${nos.join(', ')}). Its items were kept under ${nos[0]}, so check them.`);
    }
    cur.g.items.push(...grnItemsOf(p.groups));
    cur.codes += p.strs.filter((s) => /^USRW\d+$/.test(s.trim())).length;
  }
  for (const { g, codes } of list) {
    if (codes !== g.items.length) warnings.push(`${g.no || 'A part of this PDF'}: ${codes} item codes were found but ${g.items.length} lines were read, so some lines may be missing.`);
  }
  return { grns: list.map((x) => x.g), warnings };
}

export async function parseGrnPdf(buf: ArrayBuffer): Promise<{ grns: Grn[]; warnings: string[] }> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  const pages: GrnPage[] = [];
  for (let pg = 1; pg <= pdf.numPages; pg++) {
    const tc = await (await pdf.getPage(pg)).getTextContent();
    const strs: string[] = [];
    const groups = new Map<number, string[]>();
    for (const it of tc.items as unknown as PdfItem[]) {
      if (typeof it.str !== 'string') continue;
      strs.push(it.str);
      const xk = Math.round(it.transform[4] / 9) * 9;
      const g = groups.get(xk) ?? [];
      g.push(it.str.trim());
      groups.set(xk, g);
    }
    pages.push({ strs, groups: [...groups.values()] });
  }
  return grnsFromPages(pages);
}

// Attaches a parsed GRN to its outlet-day (storage name + date). Returns the key touched, or null if unreadable.
// A GRN with the same number already on the day is replaced, so uploading a PDF again corrects the day instead of leaving the old lines.
export function ingestGrn(store: Store, g: Grn): string | null {
  if (!g.no || !g.items.length || !g.date || !g.storage) return null;
  const key = norm(g.storage) + '|' + g.date;
  const d = ensure(store, key, g.storage, g.date);
  d.grns = d.grns || [];
  const at = d.grns.findIndex((x) => x.no === g.no);
  if (at >= 0) d.grns[at] = g;
  else d.grns.push(g);
  return store[key] ? key : null; // null also when the storage is not an HQ outlet
}
