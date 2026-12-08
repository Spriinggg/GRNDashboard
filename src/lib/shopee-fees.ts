// Shopee commission and fees from the e-invoices (the shopee_invoices table), set against Shopee net sales, for each outlet and half-month.
// It has no imports at run time, so it can be tested on its own (tests/shopee-fees.test.ts).
//
// What counts as "commission and fees" is decided here and nowhere else: Commission Fee, Ads Package and Marketing Ads, before tax.
// The SIM Card and EDC Rental Fee is a fixed overhead that does not follow sales, so it is left out. Manhattan Fish Market stores are out of scope.

/** One row of the shopee_invoices table: one fee line of one invoice. */
export type InvoiceRow = {
  invoice_no: string;
  store: string; // the store name as printed on the invoice
  period_from: string; // yyyy-mm-dd
  period_to: string;
  invoice_date: string;
  description: string; // the fee type
  amount: number; // before tax
  tax: number; // service tax as printed
  total: number;
};

export const COMMISSION = "Commission Fee";
export const ADS = ["Ads Package", "Marketing Ads"];
export const FEE_TYPES = [COMMISSION, ...ADS];

/** Manhattan Fish Market stores (invoices call them "The Manhattan FISH MARKET - ..." or "TMFM - ...") are not part of this. */
export const isManhattan = (store: string) => /manhattan|tmfm/i.test(store);

export type Period = { from: string; to: string };

const pad = (n: number) => String(n).padStart(2, "0");

/** The half-month a day belongs to: the 1st to the 15th, or the 16th to the last day. Shopee invoices cover exactly these. */
export function periodOfDay(iso: string): Period {
  const [y, m, d] = iso.split("-").map(Number);
  if (d <= 15) return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-15` };
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${y}-${pad(m)}-16`, to: `${y}-${pad(m)}-${pad(last)}` };
}

/** Every day from `from` to `to`, both included. */
export function daysOf(p: Period): string[] {
  const out: string[] = [];
  const end = new Date(`${p.to}T00:00:00Z`);
  for (let d = new Date(`${p.from}T00:00:00Z`); d <= end; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

/** What a store name on an invoice turned out to be. Same shape as the outlet resolver the uploads use. */
export type Resolution = { status: "mapped"; grnName: string } | { status: "blank" | "excluded" | "unmapped" | "ambiguous"; reason: string };

export type FeeRow = {
  key: string; // outlet|period start
  outlet: string; // the outlet name the app uses
  from: string;
  to: string;
  invoices: number; // how many invoices the figures come from
  commission: number;
  ads: number;
  fees: number; // commission + ads
  tax: number; // service tax on those lines, as printed
  net: number | null; // Shopee net sales of the half-month, null when no Shopee sales are loaded for it
  left: number | null; // net - fees
  pct: number | null; // fees as a percent of net sales
  /** ok: both sales and invoice. no-invoice: sales but no invoice (it may not have been issued yet). no-sales: invoice but no sales loaded. */
  status: "ok" | "no-invoice" | "no-sales";
};

export type FeeResult = {
  rows: FeeRow[];
  /** Invoice stores that did not match an outlet, with how many fee lines and how much (before tax) they hold. */
  unmatched: { store: string; lines: number; amount: number }[];
  /** Invoice lines that were left out on purpose: Manhattan stores and outlets listed as excluded. */
  ignored: { store: string; lines: number; why: "manhattan" | "excluded" }[];
};

/**
 * @param invoices every row of the shopee_invoices table
 * @param resolve  turns an invoice store name into an outlet (the same resolver the Shopee order files use)
 * @param netByDay Shopee net sales of each outlet by day: outlet name, then yyyy-mm-dd
 */
export function buildFeeRows(invoices: InvoiceRow[], resolve: (store: string) => Resolution, netByDay: Map<string, Map<string, number>>): FeeResult {
  const groups = new Map<string, { outlet: string; from: string; to: string; ids: Set<string>; commission: number; ads: number; tax: number }>();
  const unmatched = new Map<string, { lines: number; amount: number }>();
  const ignored = new Map<string, { lines: number; why: "manhattan" | "excluded" }>();
  const periods = new Map<string, Period>();

  for (const r of invoices) {
    if (!FEE_TYPES.includes(r.description)) continue;
    periods.set(r.period_from, { from: r.period_from, to: r.period_to });
    if (isManhattan(r.store)) {
      const g = ignored.get(r.store) ?? { lines: 0, why: "manhattan" as const };
      g.lines++;
      ignored.set(r.store, g);
      continue;
    }
    const res = resolve(r.store);
    if (res.status === "excluded") {
      const g = ignored.get(r.store) ?? { lines: 0, why: "excluded" as const };
      g.lines++;
      ignored.set(r.store, g);
      continue;
    }
    if (res.status !== "mapped") {
      const g = unmatched.get(r.store) ?? { lines: 0, amount: 0 };
      g.lines++;
      g.amount += r.amount;
      unmatched.set(r.store, g);
      continue;
    }
    const key = `${res.grnName}|${r.period_from}`;
    const g = groups.get(key) ?? { outlet: res.grnName, from: r.period_from, to: r.period_to, ids: new Set<string>(), commission: 0, ads: 0, tax: 0 };
    g.ids.add(r.invoice_no);
    if (r.description === COMMISSION) g.commission += r.amount;
    else g.ads += r.amount;
    g.tax += r.tax;
    groups.set(key, g);
  }

  // A half-month that has Shopee sales but no invoice yet (the invoice comes a few days after it ends) is shown too.
  const outlets = new Set<string>([...groups.values()].map((g) => g.outlet));
  for (const [outlet, days] of netByDay) {
    outlets.add(outlet);
    for (const iso of days.keys()) {
      const p = periodOfDay(iso);
      if (!periods.has(p.from)) periods.set(p.from, p);
    }
  }

  const rows: FeeRow[] = [];
  for (const outlet of outlets) {
    const days = netByDay.get(outlet);
    for (const p of periods.values()) {
      let net: number | null = null;
      if (days) for (const iso of daysOf(p)) if (days.has(iso)) net = (net ?? 0) + (days.get(iso) ?? 0);
      const g = groups.get(`${outlet}|${p.from}`);
      if (!g && net === null) continue;
      const commission = g?.commission ?? 0;
      const ads = g?.ads ?? 0;
      const fees = commission + ads;
      rows.push({
        key: `${outlet}|${p.from}`,
        outlet,
        from: p.from,
        to: p.to,
        invoices: g?.ids.size ?? 0,
        commission,
        ads,
        fees,
        tax: g?.tax ?? 0,
        net,
        left: g && net !== null ? net - fees : null,
        pct: g && net !== null && net > 0 ? (fees / net) * 100 : null,
        status: !g ? "no-invoice" : net === null ? "no-sales" : "ok",
      });
    }
  }
  rows.sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : a.outlet.localeCompare(b.outlet)));

  return {
    rows,
    unmatched: [...unmatched].map(([store, v]) => ({ store, ...v })).sort((a, b) => b.amount - a.amount),
    ignored: [...ignored].map(([store, v]) => ({ store, ...v })).sort((a, b) => a.store.localeCompare(b.store)),
  };
}

export type DayFees = { commission: number; ads: number };

/**
 * Spreads the commission and ads of every invoice over the days of its half-month, so the pages that count fees by day (By channel, P&L) can
 * use the real figures. The total of each outlet and half-month stays exactly what the invoices say, to the sen.
 *  - Commission follows the outlet's Shopee food price: a busier day takes more of it.
 *  - Ads are split evenly over the same days.
 *  - Days with Shopee sales carry the fees. A half-month with no Shopee sales loaded still gets its fees, spread over every day of the period,
 *    because the invoice is data whether or not the sales files were uploaded.
 *
 * @param resolve    invoice store name to outlet; the name it returns must be the key used in `grossByDay`
 * @param grossByDay Shopee food original price of each outlet by day: outlet key, then yyyy-mm-dd
 * @returns          outlet key, then yyyy-mm-dd, then the fees of that day
 */
export function allocateInvoices(invoices: InvoiceRow[], resolve: (store: string) => Resolution, grossByDay: Map<string, Map<string, number>>): Map<string, Map<string, DayFees>> {
  const groups = new Map<string, { outlet: string; from: string; to: string; commission: number; ads: number }>();
  for (const r of invoices) {
    if (!FEE_TYPES.includes(r.description) || isManhattan(r.store)) continue;
    const res = resolve(r.store);
    if (res.status !== "mapped") continue;
    const key = `${res.grnName}|${r.period_from}`;
    const g = groups.get(key) ?? { outlet: res.grnName, from: r.period_from, to: r.period_to, commission: 0, ads: 0 };
    if (r.description === COMMISSION) g.commission += r.amount;
    else g.ads += r.amount;
    groups.set(key, g);
  }

  const split = (cents: number, weights: number[]): number[] => {
    const sum = weights.reduce((a, b) => a + b, 0);
    const parts = weights.map((w) => Math.floor((cents * w) / sum));
    parts[parts.length - 1] += cents - parts.reduce((a, b) => a + b, 0); // what is left after rounding down goes on the last day
    return parts;
  };

  const out = new Map<string, Map<string, DayFees>>();
  for (const g of groups.values()) {
    const all = daysOf({ from: g.from, to: g.to });
    const gross = grossByDay.get(g.outlet);
    const busy = gross ? all.filter((d) => (gross.get(d) ?? 0) > 0) : [];
    const days = busy.length ? busy : all;
    const commission = split(Math.round(g.commission * 100), busy.length ? busy.map((d) => gross!.get(d) ?? 0) : days.map(() => 1));
    const ads = split(Math.round(g.ads * 100), days.map(() => 1));
    const m = out.get(g.outlet) ?? new Map<string, DayFees>();
    days.forEach((d, i) => m.set(d, { commission: commission[i] / 100, ads: ads[i] / 100 }));
    out.set(g.outlet, m);
  }
  return out;
}

export type FeeTotals = { rows: number; net: number; commission: number; ads: number; fees: number; tax: number; left: number; pct: number | null; noInvoice: number; noSales: number };

/** Totals over the rows that have both sales and an invoice. A row missing one of them is counted apart, so it cannot pull the percent. */
export function totalsOf(rows: FeeRow[]): FeeTotals {
  const t: FeeTotals = { rows: 0, net: 0, commission: 0, ads: 0, fees: 0, tax: 0, left: 0, pct: null, noInvoice: 0, noSales: 0 };
  for (const r of rows) {
    if (r.status === "no-invoice") t.noInvoice++;
    else if (r.status === "no-sales") t.noSales++;
    else {
      t.rows++;
      t.net += r.net ?? 0;
      t.commission += r.commission;
      t.ads += r.ads;
      t.fees += r.fees;
      t.tax += r.tax;
      t.left += r.left ?? 0;
    }
  }
  t.pct = t.net > 0 ? (t.fees / t.net) * 100 : null;
  return t;
}
