// The GRN cross-check as rows: every item on every GRN, matched to the Stock Movement of the same day by GRN number.
// A GRN is a delivery record. A day without one is simply a day without a delivery, so it is never "missing". The only thing that can go
// wrong is the match. It imports only types, so it can be tested on its own (tests/grn-check.test.ts).
//
// The rows are what the grn_check table holds (supabase/migrations/20261209_create_grn_check.sql). The upload writes them, so the page
// reads a few hundred small rows instead of every full day. The same function builds them from a loaded day when the table is not there.
import type { Day } from "./types";

/**
 * exact  the system recorded the same quantity in the same unit
 * unit   recorded under the same GRN number, but in another unit, so the quantities cannot be compared directly
 * qty    recorded in the same unit, but the quantity is different
 * miss   the day has a Stock Movement, but no IN record carries this GRN number and item
 * nomv   the day has no Stock Movement yet, so the item has not been matched. This is not an error
 * only   the other way round: the Stock Movement received the item under a GRN number that has no uploaded GRN, so the GRN may not have been
 *        uploaded. It has no GRN quantity, and it is not a GRN item or a delivery (see grnCheckRows)
 */
export type GrnStatus = "exact" | "unit" | "qty" | "miss" | "nomv" | "only";
export const STATUS_LABEL: Record<GrnStatus, string> = {
  exact: "Matched",
  unit: "Matched in another unit",
  qty: "Quantity differs",
  miss: "Not found in movement",
  nomv: "Not checked yet",
  only: "In movement, GRN not uploaded",
};

/** One row of the grn_check table. */
export type GrnRow = {
  id: string; // "<day id>|<GRN number>|<position on the GRN>"
  day_id: string; // the same id as the full day, "OUTLETKEY|dd/mm/yyyy"
  outlet_key: string;
  outlet: string;
  date: string; // dd/mm/yyyy
  date_iso: string; // yyyy-mm-dd
  grn_no: string;
  code: string;
  descr: string;
  qty: number;
  uom: string;
  status: GrnStatus;
  in_qty: number | null; // what the Stock Movement recorded under this GRN number, when it did
  in_uom: string | null;
};

/** The columns asked for when the rows are read. */
export const GRN_COLUMNS = "id,day_id,outlet_key,outlet,date,date_iso,grn_no,code,descr,qty,uom,status,in_qty,in_uom";

/** "24/11/2026" to "2026-11-24", or "" when it is not a date. */
export const isoOf = (s: string) => {
  const m = String(s ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
};

/** The rows of one day, one for each item of each uploaded GRN, then one for each item the Stock Movement received under a GRN number that has no
 *  uploaded GRN ("only"). A day with no GRN and no GRN receipt in its movement gives no rows. */
export function grnCheckRows(dayId: string, d: Day): GrnRow[] {
  const iso = isoOf(d.date);
  // What the Stock Movement recorded as IN, by GRN number and item. The GRN number sits in brackets in the event's text.
  const idx = new Map<string, { in: number; uom: string }>();
  if (d.mv) {
    for (const code of Object.keys(d.mv)) {
      for (const e of d.mv[code].events) {
        const m = String(e.r).match(/\((GRN\/\d+\/\d+)\)/);
        if (m && e.in > 0) {
          const k = m[1] + "|" + code;
          const hit = idx.get(k) ?? { in: 0, uom: e.u || "" };
          hit.in += e.in;
          idx.set(k, hit);
        }
      }
    }
  }
  const rows: GrnRow[] = [];
  const uploaded = new Set((d.grns ?? []).map((g) => g.no));
  for (const g of d.grns ?? []) {
    g.items.forEach((it, i) => {
      let status: GrnStatus;
      let inQty: number | null = null;
      let inUom: string | null = null;
      if (!d.mv) {
        status = "nomv";
      } else {
        const hit = idx.get(g.no + "|" + it.code);
        if (!hit) {
          status = "miss";
        } else {
          inQty = +hit.in.toFixed(3);
          inUom = hit.uom;
          status = hit.uom !== it.uom ? "unit" : Math.abs(hit.in - it.qty) < 1e-6 ? "exact" : "qty";
        }
      }
      rows.push({
        id: `${dayId}|${g.no}|${i}`,
        day_id: dayId,
        outlet_key: d.ok,
        outlet: d.outlet,
        date: d.date,
        date_iso: iso,
        grn_no: g.no,
        code: it.code,
        descr: it.desc || "",
        qty: it.qty,
        uom: it.uom || "",
        status,
        in_qty: inQty,
        in_uom: inUom,
      });
    });
  }
  // The movement's own receipts under a GRN number nobody uploaded. Only a day that has a movement can show them.
  if (d.mv) {
    const seen = new Map<string, { no: string; code: string; name: string; in: number; uom: string }>();
    for (const code of Object.keys(d.mv)) {
      for (const e of d.mv[code].events) {
        const m = String(e.r).match(/\((GRN\/\d+\/\d+)\)/);
        if (!m || !(e.in > 0) || uploaded.has(m[1])) continue;
        const k = m[1] + "|" + code;
        const hit = seen.get(k) ?? { no: m[1], code, name: d.mv[code].name || "", in: 0, uom: e.u || "" };
        hit.in += e.in;
        seen.set(k, hit);
      }
    }
    let i = 0;
    for (const h of seen.values()) {
      rows.push({
        id: `${dayId}|${h.no}|m${i++}`,
        day_id: dayId,
        outlet_key: d.ok,
        outlet: d.outlet,
        date: d.date,
        date_iso: iso,
        grn_no: h.no,
        code: h.code,
        descr: h.name,
        qty: 0,
        uom: "",
        status: "only",
        in_qty: +h.in.toFixed(3),
        in_uom: h.uom,
      });
    }
  }
  return rows;
}

/** One outlet on one day, counted. This is a row of the grn_check_daily view, and what the charts draw. */
export type DailyRoll = {
  outlet_key: string;
  outlet: string;
  date_iso: string;
  grns: number;
  items: number;
  n_exact: number;
  n_unit: number;
  n_qty: number;
  n_miss: number;
  n_nomv: number;
  n_only: number; // items received in the movement under a GRN that is not uploaded. They are not in `items` and `grns`
};

/** The same counts the view gives, worked out from rows. Used when the table is not there. */
export function rollupDaily(rows: GrnRow[]): DailyRoll[] {
  const by = new Map<string, DailyRoll & { set: Set<string> }>();
  for (const r of rows) {
    const k = r.outlet_key + "|" + r.date_iso;
    const e = by.get(k) ?? { outlet_key: r.outlet_key, outlet: r.outlet, date_iso: r.date_iso, grns: 0, items: 0, n_exact: 0, n_unit: 0, n_qty: 0, n_miss: 0, n_nomv: 0, n_only: 0, set: new Set<string>() };
    if (r.status === "only") {
      e.n_only++;
    } else {
      e.items++;
      e.set.add(r.grn_no);
      if (r.status === "exact") e.n_exact++;
      else if (r.status === "unit") e.n_unit++;
      else if (r.status === "qty") e.n_qty++;
      else if (r.status === "miss") e.n_miss++;
      else e.n_nomv++;
    }
    by.set(k, e);
  }
  return [...by.values()].map(({ set, ...e }) => ({ ...e, grns: set.size }));
}

export type Totals = {
  grns: number;
  days: number;
  items: number;
  matched: number; // exact, or recorded in another unit
  differs: number;
  missing: number;
  unchecked: number;
  checked: number; // items that had a Stock Movement to be matched against
  movementOnly: number; // items the movement received under a GRN that is not uploaded
};

export function totalsOf(daily: DailyRoll[]): Totals {
  const t: Totals = { grns: 0, days: 0, items: 0, matched: 0, differs: 0, missing: 0, unchecked: 0, checked: 0, movementOnly: 0 };
  const days = new Set<string>();
  for (const d of daily) {
    t.grns += d.grns;
    t.items += d.items;
    t.matched += d.n_exact + d.n_unit;
    t.differs += d.n_qty;
    t.missing += d.n_miss;
    t.unchecked += d.n_nomv;
    t.movementOnly += d.n_only ?? 0;
    if (d.grns > 0) days.add(d.date_iso);
  }
  t.days = days.size;
  t.checked = t.items - t.unchecked;
  return t;
}

export type TrendPoint = { iso: string; label: string; rate: number | null; matched: number; checked: number; unchecked: number; weekly: boolean };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// The Sunday that opens the week a day falls in, as yyyy-mm-dd, worked out in UTC so the time zone cannot move it.
const sundayOf = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
};
const labelOf = (iso: string) => `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]}`;

/** Match rate over time: the share of checked items that matched. By day, or by week when there are more than `maxDays` days. A bucket with
 *  nothing checked has no rate (null), so the line has a gap there instead of a false zero. */
export function trendOf(daily: DailyRoll[], maxDays = 45): TrendPoint[] {
  const dates = new Set(daily.map((d) => d.date_iso));
  const weekly = dates.size > maxDays;
  const by = new Map<string, { matched: number; checked: number; unchecked: number }>();
  for (const d of daily) {
    const k = weekly ? sundayOf(d.date_iso) : d.date_iso;
    const e = by.get(k) ?? { matched: 0, checked: 0, unchecked: 0 };
    e.matched += d.n_exact + d.n_unit;
    e.checked += d.items - d.n_nomv;
    e.unchecked += d.n_nomv;
    by.set(k, e);
  }
  return [...by.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([iso, e]) => ({ iso, label: weekly ? `Week of ${labelOf(iso)}` : labelOf(iso), rate: e.checked ? (e.matched / e.checked) * 100 : null, ...e, weekly }));
}

export type OutletRoll = { key: string; name: string; checked: number; matched: number; issues: number; unchecked: number };

/** For each outlet, how many checked items matched and how many did not (quantity differs or not found), the outlets with the most issues first. */
export function outletRolls(daily: DailyRoll[]): OutletRoll[] {
  const by = new Map<string, OutletRoll>();
  for (const d of daily) {
    const e = by.get(d.outlet_key) ?? { key: d.outlet_key, name: d.outlet, checked: 0, matched: 0, issues: 0, unchecked: 0 };
    e.checked += d.items - d.n_nomv;
    e.matched += d.n_exact + d.n_unit;
    e.issues += d.n_qty + d.n_miss;
    e.unchecked += d.n_nomv;
    by.set(d.outlet_key, e);
  }
  return [...by.values()].sort((a, b) => b.issues - a.issues || b.checked - a.checked || a.name.localeCompare(b.name));
}

const n = (x: number) => (Math.round(x * 1000) / 1000).toLocaleString("en");

/** The sentence a person reads when pointing at a status: what it means for this item. */
export function statusTip(r: Pick<GrnRow, "status" | "grn_no" | "code" | "qty" | "uom" | "in_qty" | "in_uom">): string {
  switch (r.status) {
    case "exact":
      return `The system recorded ${n(r.qty)} ${r.uom} under ${r.grn_no}, the same as the GRN.`;
    case "unit":
      return `The system recorded ${n(r.in_qty ?? 0)} ${r.in_uom || "units"} under ${r.grn_no}, but the GRN says ${n(r.qty)} ${r.uom}. The units are different, so the quantities cannot be compared directly.`;
    case "qty": {
      const diff = (r.in_qty ?? 0) - r.qty;
      return `The GRN says ${n(r.qty)} ${r.uom} but the system recorded ${n(r.in_qty ?? 0)} ${r.in_uom || r.uom} under ${r.grn_no}, a difference of ${diff > 0 ? "+" : "−"}${n(Math.abs(diff))}.`;
    }
    case "miss":
      return `This day has a Stock Movement, but no IN record carries ${r.grn_no} for item ${r.code}. The item may not have been received into the system, or it was received under a different GRN number.`;
    case "only":
      return `The Stock Movement received ${n(r.in_qty ?? 0)} ${r.in_uom || "units"} of this item under ${r.grn_no}, but no GRN with that number is uploaded for this day. The GRN may not have been uploaded. Upload the GRN PDF to match it. There is no GRN quantity to compare.`;
    default:
      return "No Stock Movement is uploaded for this day, so this item has not been matched yet. This is not an error. The GRN itself is recorded.";
  }
}
