import type { Day, Store } from "@/lib/types";
import type { SummaryRow } from "@/lib/day-summary";
import { dKey, dayChecks, toIsoDate, totVar } from "@/lib/calc";

export type DayRow = {
  key: string;
  ok: string; // outlet key
  outlet: string;
  date: string; // dd/mm/yyyy
  iso: string; // yyyy-mm-dd
  counted: boolean;
  nCounts: number;
  grn: boolean; // a GRN was uploaded for the day. This is not a check: a day with no GRN is a day with no delivery
  grns: number; // how many GRNs were uploaded that day
  ded: boolean;
  complete: boolean; // the stock count and the POS deductions are both there
  missing: number; // how many of those two checks are missing
  total: number; // food variance of the day, 0 when there was no count
  sample: boolean;
};

// The short row saved in the day_summary table for one full day, worked out the same way dayRows does (see lib/day-summary.ts). A day whose date
// is not in dd/mm/yyyy form has no summary row (null).
export function daySummaryRow(key: string, x: Day): SummaryRow | null {
  const iso = toIsoDate(x.date);
  if (!iso) return null;
  const c = dayChecks(x);
  return { id: key, outlet_key: x.ok, outlet: x.outlet, date: x.date, date_iso: iso, counted: !!x.nCounts, n_counts: x.nCounts ?? 0, has_grn: c.hasGrn, has_ded: c.hasDed || !!x.sales, variance: totVar(x), sample: !!x.sample };
}

// One row for every outlet and day that has any file loaded. Two checks make a day complete: was stock counted, and do the POS deductions
// show (in the stock movement or the sales). A GRN is a delivery record, so it is shown (grn, grns) but a day without one is not missing anything.
export function dayRows(store: Store, grnDocs: string[]): DayRow[] {
  return Object.keys(store)
    .map((key) => {
      const x = store[key];
      const c = dayChecks(x);
      const counted = !!x.nCounts;
      const grns = x.grns?.length ?? 0;
      const grn = grns > 0 || (x.sample && grnDocs.length > 0);
      const ded = c.hasDed || !!x.sales;
      const missing = [counted, ded].filter((v) => !v).length;
      return { key, ok: x.ok, outlet: x.outlet, date: x.date, iso: toIsoDate(x.date), counted, nCounts: x.nCounts ?? 0, grn, grns, ded, complete: missing === 0, missing, total: totVar(x), sample: x.sample };
    })
    .sort((a, b) => dKey(b.date) - dKey(a.date) || a.outlet.localeCompare(b.outlet));
}
