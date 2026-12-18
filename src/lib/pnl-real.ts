// Real cost of food for the Profit & loss page, worked out from the uploaded stock count, stock movement and GRN files.
// Net sales, the channel split and the platform fees already come from the real sales files (pnl-mock / channel-mock),
// so only the two food figures are added here:
//   • "Food used (stock count)" is what the stock count and movement say was used. It is money().actual — the SAME
//     calculation the Food variance page uses — so the cost of food on this page tallies with that page to the sen.
//   • "Purchases (GRN)" values the food goods received against a GRN at the stock-movement unit cost, because the GRN
//     file itself carries quantities only, not prices.
// Nothing here is generated: an outlet with no stock file in the chosen dates keeps a cost of food of 0.
import { money, norm, toIsoDate } from "@/lib/calc";
import { inFilter } from "@/lib/date-span";
import type { DateSpan, Dow } from "@/lib/date-span";
import { LAST_M, MONTHS, lastDay } from "@/lib/overview-mock";
import { addPnl, grossOf, marginOf, pnlOf } from "@/lib/pnl-mock";
import type { Basis, Pnl, PnlTrendPoint } from "@/lib/pnl-mock";
import type { Day, Store } from "@/lib/types";

export type RealFood = { used: number; grn: number; ideal: number; sales: number; days: number };

const isoOf = (m: number, d: number) => `2026-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

// Purchases (GRN) in ringgit for one day: food items received against a GRN (matched in the stock movement by the GRN
// number in the reason), valued at the movement's unit cost for that item.
function grnValue(d: Day): number {
  if (d._tier === "slim" && d._food) return d._food.grn; // a short day: worked out by the database from the full day (day_slim_data)
  if (!d.items || !d.mv) return 0;
  let v = 0;
  for (const it of d.items) {
    if (it.cat !== "FOOD") continue;
    const mv = d.mv[it.code];
    if (!mv) continue;
    let inq = 0;
    for (const e of mv.events) if (e.in > 0 && /\(GRN\/\d+\/\d+\)/.test(String(e.r))) inq += e.in;
    if (inq) v += inq * mv.cost;
  }
  return v;
}

// Real food cost by outlet name (normalised) over the days in the span. Food used comes from money(), so only days that
// have the sales file and the stock movement count towards it; purchases count wherever a GRN was received. Sample days
// are left out — pnl-mock handles those when the sample flag is on.
export function realFoodByName(store: Store, span: DateSpan, dow: Dow = "all"): Map<string, RealFood> {
  const out = new Map<string, RealFood>();
  for (const key of Object.keys(store)) {
    const d = store[key];
    if (d.sample) continue;
    const iso = toIsoDate(d.date);
    if (!iso || !inFilter(iso, span, dow)) continue;
    const name = norm(d.outlet);
    const cur = out.get(name) ?? { used: 0, grn: 0, ideal: 0, sales: 0, days: 0 };
    const m = money(d);
    if (m.ok) {
      cur.used += m.actual;
      cur.ideal += m.ideal;
      cur.sales += m.sales;
      cur.days++;
    }
    cur.grn += grnValue(d);
    out.set(name, cur);
  }
  return out;
}

// A day whose food used is below minus this many ringgit cannot be real: stock cannot be used in a negative amount. It means the count found far more
// stock than the system expects, almost always a quantity typed without its decimal point. Same size as the "large" rule on the Anomaly variance page.
export const IMPOSSIBLE_RM = 1000;

export type ImpossibleDay = { outlet: string; iso: string; actual: number; sales: number };
export type Impossible = { days: number; sum: number; outlets: number; worst: ImpossibleDay[] };

// The days in the span (for the given outlets, or all when `names` is null) whose food used is impossible, how much they add up to, and the worst few.
export function impossibleFoodDays(store: Store, span: DateSpan, names: ReadonlySet<string> | null, dow: Dow = "all", top = 3): Impossible {
  const found: ImpossibleDay[] = [];
  for (const key of Object.keys(store)) {
    const d = store[key];
    if (d.sample) continue;
    if (names && !names.has(norm(d.outlet))) continue;
    const iso = toIsoDate(d.date);
    if (!iso || !inFilter(iso, span, dow)) continue;
    const m = money(d);
    if (m.ok && m.actual <= -IMPOSSIBLE_RM) found.push({ outlet: d.outlet, iso, actual: m.actual, sales: m.sales });
  }
  found.sort((a, b) => a.actual - b.actual);
  return { days: found.length, sum: found.reduce((t, x) => t + x.actual, 0), outlets: new Set(found.map((x) => norm(x.outlet))).size, worst: found.slice(0, top) };
}

// A copy of one outlet's P&L with the real cost of food put in. Net sales, channels and fees are kept as they are.
// An outlet with no real stock file in the span is returned unchanged (0 in real mode, the sample figure in sample mode).
export function withRealFood(p: Pnl, name: string, map: Map<string, RealFood>): Pnl {
  const rf = map.get(norm(name));
  return rf ? { ...p, used: rf.used, grn: rf.grn } : p;
}

// The real cost of food of the given outlets summed into one P&L, keeping its net sales and fees. When none of the
// outlets has a real stock file, `total` is returned unchanged so the sample flag still works.
export function totalRealFood(total: Pnl, names: string[], map: Map<string, RealFood>): Pnl {
  let used = 0;
  let grn = 0;
  let any = false;
  for (const n of names) {
    const rf = map.get(norm(n));
    if (rf) {
      used += rf.used;
      grn += rf.grn;
      any = true;
    }
  }
  return any ? { ...total, used, grn } : total;
}

// The year-by-month trend with the real cost of food, mirroring pnlTrend. Net sales and fees per month come from the
// real sales files (pnlOf); the food used and purchases are injected from the stock files for the same month. A month
// with no real stock file keeps the sample figure, so the chart is never blank in a demo.
export function pnlTrendReal(store: Store, names: string[], basis: Basis): PnlTrendPoint[] {
  const out: PnlTrendPoint[] = [];
  for (let m = 0; m <= LAST_M; m++) {
    const days = lastDay(m);
    let t: Pnl | null = null;
    for (const n of names) {
      const p = pnlOf(n, [[m, 1, days]]);
      t = t ? addPnl(t, p) : p;
    }
    if (!t || !t.sales) continue;
    const rf = realFoodByName(store, { from: isoOf(m, 1), to: isoOf(m, days) });
    let used = 0;
    let grn = 0;
    let any = false;
    for (const n of names) {
      const e = rf.get(norm(n));
      if (e) {
        used += e.used;
        grn += e.grn;
        any = true;
      }
    }
    if (any) t = { ...t, used, grn };
    out.push({ id: String(m), label: MONTHS[m], sales: t.sales / days, gp: grossOf(t, basis) / days, margin: marginOf(t, basis) * 100, grn: t.grn / days, used: t.used / days });
  }
  return out;
}
