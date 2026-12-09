import type { Store } from "@/lib/types";
import { dayChecks, grnCheck, money, statusOf, toIsoDate, totVar } from "@/lib/calc";
import { NO_SPAN, fromIso, inFilter, type DateSpan, type Dow } from "@/lib/date-span";

// One day of one outlet, with a figure from each kind of file. A figure is null when that file is not loaded for the day.
export type PerfDay = {
  iso: string;
  short: number | null; // RM short on the stock count (items under what the system expects), null with no count
  net: number | null; // short less over
  sales: number | null; // net sales (RM)
  fcActual: number | null; // food cost %, what the count found
  fcIdeal: number | null; // food cost %, what it should have been
  grnTotal: number; // GRN items posted
  grnMissing: number; // GRN items not found in the stock movement
  used: number | null; // RM of stock the POS deducted, from the stock movement
  counted: boolean;
  hasGrn: boolean;
  hasMove: boolean;
  hasSales: boolean;
};

export type Perf = {
  days: PerfDay[];
  shortItems: { name: string; value: number }[]; // items most short over the period, RM
  critItems: number; // item-days short by RM 50 or more
  short: number;
  net: number;
  sales: number;
  grnTotal: number;
  grnMissing: number;
  fcActual: number | null; // food cost % over the days that have both sales and movement
  fcIdeal: number | null;
  complete: number; // days with a count, a GRN and POS deductions all present
  byCat: { cat: string; value: number }[]; // RM short for each stock category, most short first
  byDow: { day: string; short: number | null; sales: number | null }[]; // average per counted / sales day, Monday to Sunday
};

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Everything one outlet has in the loaded days, inside the dates and day-of-week chosen.
export function outletPerf(store: Store, oks: string | string[], span: DateSpan = NO_SPAN, dow: Dow = "all"): Perf {
  const want = new Set(Array.isArray(oks) ? oks : [oks]);
  // One row for each day. With many outlets, the day adds their figures together.
  type Acc = { short: number | null; net: number | null; sales: number | null; fcSales: number; fcAct: number; fcIdeal: number; fc: boolean; grnTotal: number; grnMissing: number; used: number | null; counted: boolean; hasGrn: boolean; hasMove: boolean; hasSales: boolean };
  const acc = new Map<string, Acc>();
  const add = (a: number | null, b: number | null) => (b === null ? a : (a ?? 0) + b);
  const byItem = new Map<string, number>();
  const byCat = new Map<string, number>();
  const dowAcc = DOW.map(() => ({ short: 0, nShort: 0, sales: 0, nSales: 0 }));
  let critItems = 0, short = 0, net = 0, sales = 0, grnTotal = 0, grnMissing = 0, fcSales = 0, fcA = 0, fcI = 0, complete = 0;
  for (const k in store) {
    const d = store[k];
    if (!want.has(d.ok)) continue;
    const iso = toIsoDate(d.date);
    if (!iso || !inFilter(iso, span, dow)) continue;
    const items = d.items ?? [];
    const counted = !!d.nCounts || items.length > 0;
    const dayShort = items.reduce((s, i) => s + (i.varrm < 0 ? -i.varrm : 0), 0);
    for (const i of items) {
      if (i.varrm < 0) {
        byItem.set(i.name, (byItem.get(i.name) ?? 0) - i.varrm);
        const c = (i.cat || "Other").toUpperCase();
        byCat.set(c, (byCat.get(c) ?? 0) - i.varrm);
      }
      if (statusOf(i)[0] === "crit") critItems++;
    }
    const m = money(d);
    // Only a day with a Stock Movement has anything to match a GRN against. A day without one is not missing anything, so it adds no GRN items here.
    const g = d.mv ? (grnCheck(d) ?? []).reduce((a, c) => ({ t: a.t + c.total, m: a.m + c.miss }), { t: 0, m: 0 }) : { t: 0, m: 0 };
    const c = dayChecks(d);
    const hasSales = !!d.sales;
    const hasMove = !!d.mv && Object.keys(d.mv).length > 0;
    const used = d.mv ? Object.values(d.mv).reduce((s, v) => s + v.outPos * v.cost, 0) : null;
    if (counted) {
      short += dayShort;
      net += totVar(d);
    }
    if (d.sales) sales += d.sales.net || 0;
    const w = (fromIso(iso).getDay() + 6) % 7; // Monday is 0
    if (counted) {
      dowAcc[w].short += dayShort;
      dowAcc[w].nShort++;
    }
    if (d.sales) {
      dowAcc[w].sales += d.sales.net || 0;
      dowAcc[w].nSales++;
    }
    grnTotal += g.t;
    grnMissing += g.m;
    if (m.ok) {
      fcSales += m.sales;
      fcA += m.actual;
      fcI += m.ideal;
    }
    if (counted && (c.hasGrn || g.t > 0) && (c.hasDed || hasSales)) complete++;
    const a = acc.get(iso) ?? { short: null, net: null, sales: null, fcSales: 0, fcAct: 0, fcIdeal: 0, fc: false, grnTotal: 0, grnMissing: 0, used: null, counted: false, hasGrn: false, hasMove: false, hasSales: false };
    a.short = add(a.short, counted ? dayShort : null);
    a.net = add(a.net, counted ? totVar(d) : null);
    a.sales = add(a.sales, d.sales ? d.sales.net || 0 : null);
    if (m.ok) {
      a.fc = true;
      a.fcSales += m.sales;
      a.fcAct += m.actual;
      a.fcIdeal += m.ideal;
    }
    a.grnTotal += g.t;
    a.grnMissing += g.m;
    a.used = add(a.used, hasMove ? used : null);
    a.counted ||= counted;
    a.hasGrn ||= c.hasGrn || !!d.grns?.length;
    a.hasMove ||= c.hasDed || hasSales;
    a.hasSales ||= hasSales;
    acc.set(iso, a);
  }
  const days: PerfDay[] = [...acc]
    .map(([iso, a]) => ({
      iso,
      short: a.short,
      net: a.net,
      sales: a.sales,
      fcActual: a.fc && a.fcSales ? (a.fcAct / a.fcSales) * 100 : null,
      fcIdeal: a.fc && a.fcSales ? (a.fcIdeal / a.fcSales) * 100 : null,
      grnTotal: a.grnTotal,
      grnMissing: a.grnMissing,
      used: a.used,
      counted: a.counted,
      hasGrn: a.hasGrn,
      hasMove: a.hasMove,
      hasSales: a.hasSales,
    }))
    .sort((x, y) => x.iso.localeCompare(y.iso));
  const shortItems = [...byItem].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 8);
  return { days, shortItems, critItems, short, net, sales, grnTotal, grnMissing, fcActual: fcSales ? (fcA / fcSales) * 100 : null, fcIdeal: fcSales ? (fcI / fcSales) * 100 : null,
    complete,
    byCat: [...byCat].map(([cat, value]) => ({ cat, value })).sort((a, b) => b.value - a.value),
    byDow: DOW.map((day, i) => ({ day, short: dowAcc[i].nShort ? dowAcc[i].short / dowAcc[i].nShort : null, sales: dowAcc[i].nSales ? dowAcc[i].sales / dowAcc[i].nSales : null })),
  };
}
