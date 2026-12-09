// The Food variance (all outlets) figures, worked out from the real stock count files that were uploaded. Nothing here is generated.
// One cell is an outlet and an item over the dates chosen: what each counted day found against what the system expected.
import { SHORT_RM } from "@/lib/variance-mock";
import type { Pattern } from "@/lib/variance-mock";
import { SHOW_SAMPLE } from "@/lib/flags";
import { fmtS, money, norm } from "@/lib/calc";
import type { DayRow } from "@/lib/checks";
import { fromIso, inFilter } from "@/lib/date-span";
import type { DateSpan, Dow } from "@/lib/date-span";
import { outletLocations } from "@/lib/outlet-locations";
import type { Region } from "@/lib/outlet-locations";
import type { Store } from "@/lib/types";
import { addExtreme, emptyExtreme } from "@/lib/variance-guard";
import type { ExtremeTally } from "@/lib/variance-guard";

export type RItem = { code: string; name: string; cat: string; uom: string };
export type ROutlet = { ok: string; name: string; area: string; region: Region | null };
export type RDay = { iso: string; label: string; sub: string };
export type RCell = {
  o: number; // position in outlets
  i: number; // position in items
  vals: (number | null)[]; // value of each day in RM, null where nobody counted
  net: number; // sum of the days
  short: number; // sum of the days that were under
  days: number; // days that were counted
  daysShort: number; // days short by RM 10 or more
  last: { sys: number; phys: number; varq: number } | null; // the latest count
  pattern: Pattern;
};
export type RTrust = { name: string; area: string; days: number; noCount: number; noDed: number; complete: number };
export type RealGrid = {
  days: RDay[];
  outlets: ROutlet[];
  items: RItem[];
  cells: RCell[];
  daySales: number[][]; // sales of each outlet on each day
  sales: number[]; // sales of each outlet over the dates
  fc: { sales: number[]; actual: number[]; ideal: number[] }; // food cost of the days that have both the sales and the movement file
  trust: RTrust[];
  extreme: ExtremeTally; // lines left out because they were RM 1,000 or more away in one day (only when a limit was given)
};

const place = new Map(outletLocations.map((l) => [norm(l.name), l]));

// `rows` is the list from dayRows (one per outlet and day that has any file). Only days inside the dates and weekdays chosen are used.
// `hide`: the counts that look like data entry mistakes ("outlet|item|day" keys, see lib/anomaly-lines). By default every count is in the figures.
// Give the keys to leave those counts out of the figures; they are then tallied in `extreme` so they can still be shown.
export function buildRealGrid(rows: DayRow[], store: Store, span: DateSpan, dow: Dow, hide?: Set<string>): RealGrid {
  const scoped = rows.filter((r) => r.iso && inFilter(r.iso, span, dow) && (SHOW_SAMPLE || !r.sample));

  const days: RDay[] = [...new Map(scoped.map((r) => [r.iso, r.date])).entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([iso, date]) => ({ iso, label: fmtS(date), sub: fromIso(iso).toLocaleDateString("en-GB", { weekday: "short" }) }));
  const dayAt = new Map(days.map((d, k) => [d.iso, k]));

  const outlets: ROutlet[] = [...new Map(scoped.map((r) => [r.ok, r.outlet])).entries()]
    .map(([ok, name]) => ({ ok, name, area: place.get(ok)?.area ?? "", region: place.get(ok)?.region ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const outletAt = new Map(outlets.map((o, k) => [o.ok, k]));

  const itemMap = new Map<string, RItem>();
  const cellMap = new Map<string, { o: number; code: string; vals: (number | null)[]; sys: number; phys: number; varq: number; lastDay: number }>();
  const daySales = outlets.map(() => days.map(() => 0));
  const fc = { sales: outlets.map(() => 0), actual: outlets.map(() => 0), ideal: outlets.map(() => 0) };
  const extreme = emptyExtreme();

  for (const r of scoped) {
    const x = store[r.key];
    if (!x) continue;
    const o = outletAt.get(r.ok)!;
    const k = dayAt.get(r.iso)!;
    daySales[o][k] = x.sum?.sales ?? x.sales?.net ?? 0;
    const m = money(x);
    if (m.ok) {
      fc.sales[o] += m.sales;
      fc.actual[o] += m.actual;
      fc.ideal[o] += m.ideal;
    }
    for (const it of x.items ?? []) {
      if (!itemMap.has(it.code)) itemMap.set(it.code, { code: it.code, name: it.name, cat: it.cat, uom: it.uom });
      if (hide?.has(`${outlets[o].ok}|${it.code}|${r.iso}`)) {
        addExtreme(extreme, { outlet: outlets[o].name, ok: outlets[o].ok, item: it.name, code: it.code, iso: r.iso, rm: it.varrm });
        continue;
      }
      const key = `${o}|${it.code}`;
      let c = cellMap.get(key);
      if (!c) cellMap.set(key, (c = { o, code: it.code, vals: days.map(() => null), sys: 0, phys: 0, varq: 0, lastDay: -1 }));
      c.vals[k] = it.varrm;
      if (k >= c.lastDay) Object.assign(c, { sys: it.sys, phys: it.phys, varq: it.varq, lastDay: k });
    }
  }

  const items = [...itemMap.values()].sort((a, b) => a.name.localeCompare(b.name));
  const itemAt = new Map(items.map((it, k) => [it.code, k]));
  const cells: RCell[] = [...cellMap.values()].map((c) => {
    let net = 0, short = 0, n = 0, ds = 0;
    for (const v of c.vals) {
      if (v === null) continue;
      net += v;
      if (v < 0) short -= v;
      n++;
      if (v <= -SHORT_RM) ds++;
    }
    const pattern: Pattern = ds >= 3 && ds >= 0.4 * n ? "repeat" : ds >= 1 ? "some" : "clear";
    return { o: c.o, i: itemAt.get(c.code)!, vals: c.vals, net, short, days: n, daysShort: ds, last: { sys: c.sys, phys: c.phys, varq: c.varq }, pattern };
  });

  // Are the numbers fit to trust? One row for each outlet, counting its loaded days that lack the count or the POS deduction. A GRN is a delivery record, so a day without one is not a gap.
  const trust: RTrust[] = outlets.map((o) => ({ name: o.name, area: o.area, days: 0, noCount: 0, noDed: 0, complete: 0 }));
  for (const r of scoped) {
    const t = trust[outletAt.get(r.ok)!];
    t.days++;
    if (!r.counted) t.noCount++;
    if (!r.ded) t.noDed++;
    if (r.complete) t.complete++;
  }

  return { days, outlets, items, cells, daySales, sales: daySales.map((d) => d.reduce((s, v) => s + v, 0)), fc, trust, extreme };
}
