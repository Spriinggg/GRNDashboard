// The short copy of every saved day that the Count & GRN page reads (the day_summary table, see supabase/migrations/20261207000001_create_day_summary.sql).
// It has no imports at run time, so it can be tested on its own (tests/day-summary.test.ts).
import type { DayRow } from "./checks";

/** One row of the day_summary table. */
export type SummaryRow = {
  id: string; // the same id as the full day, "OUTLETKEY|dd/mm/yyyy"
  outlet_key: string;
  outlet: string;
  date: string; // dd/mm/yyyy
  date_iso: string; // yyyy-mm-dd
  counted: boolean;
  n_counts: number;
  has_grn: boolean;
  has_ded: boolean;
  variance: number;
  sample: boolean;
};

/** The columns asked for when the summary is read. */
export const SUMMARY_COLUMNS = "id,outlet_key,outlet,date,date_iso,counted,n_counts,has_grn,has_ded,variance,sample";

/** How many GRNs were uploaded for each outlet and day, by "OUTLETKEY|yyyy-mm-dd". The summary rows do not carry it (their has_grn is about the stock movement), so it comes from the grn_check table. */
export type GrnDays = ReadonlyMap<string, number>;
export const grnDayKey = (outletKey: string, iso: string) => outletKey + "|" + iso;

/** A summary row as the row the page draws. A sample day counts as having a GRN when sample GRN documents are loaded, as dayRows does.
 *  A GRN is a delivery record, so it is shown but never counts as a missing check: only the stock count and the POS deductions do. */
export function summaryToDayRow(r: SummaryRow, grnDocs: string[], grnDays?: GrnDays): DayRow {
  const grns = grnDays?.get(grnDayKey(r.outlet_key, r.date_iso)) ?? 0;
  const grn = grns > 0 || (r.sample && grnDocs.length > 0);
  const missing = [r.counted, r.has_ded].filter((v) => !v).length;
  return {
    key: r.id,
    ok: r.outlet_key,
    outlet: r.outlet,
    date: r.date,
    iso: r.date_iso,
    counted: r.counted,
    nCounts: r.n_counts,
    grn,
    grns,
    ded: r.has_ded,
    complete: missing === 0,
    missing,
    total: Number(r.variance) || 0,
    sample: r.sample,
  };
}

/** All summary rows as page rows, newest day first and then by outlet name, the same order dayRows gives. */
export function summaryDayRows(rows: SummaryRow[], grnDocs: string[], grnDays?: GrnDays): DayRow[] {
  return rows
    .map((r) => summaryToDayRow(r, grnDocs, grnDays))
    .sort((a, b) => (a.iso < b.iso ? 1 : a.iso > b.iso ? -1 : a.outlet.localeCompare(b.outlet)));
}

/** True when the error says the table is not there (it has not been created yet), as opposed to a failed request. */
export function isMissingTable(e: unknown): boolean {
  const err = (e ?? {}) as { code?: unknown; status?: unknown; message?: unknown };
  const code = String(err.code ?? "");
  return code === "PGRST205" || code === "42P01" || Number(err.status) === 404 || /schema cache|does not exist|not found/i.test(String(err.message ?? ""));
}
