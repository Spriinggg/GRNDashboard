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
  grn: boolean;
  ded: boolean;
  complete: boolean;
  missing: number; // how many of the three checks are missing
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

// One row for every outlet and day that has any file loaded, with the three checks the page is about:
// was stock counted, was a GRN posted, and do the POS deductions show in the stock movement.
export function dayRows(store: Store, grnDocs: string[]): DayRow[] {
  return Object.keys(store)
    .map((key) => {
      const x = store[key];
      const c = dayChecks(x);
      const counted = !!x.nCounts;
      const grn = c.hasGrn || (x.sample && grnDocs.length > 0);
      const ded = c.hasDed || !!x.sales;
      const missing = [counted, grn, ded].filter((v) => !v).length;
      return { key, ok: x.ok, outlet: x.outlet, date: x.date, iso: toIsoDate(x.date), counted, nCounts: x.nCounts ?? 0, grn, ded, complete: missing === 0, missing, total: totVar(x), sample: x.sample };
    })
    .sort((a, b) => dKey(b.date) - dKey(a.date) || a.outlet.localeCompare(b.outlet));
}
