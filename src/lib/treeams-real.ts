// The Treeams page on real data: the uploaded checklist report, day by day. It gives the same shapes as treeams-mock.ts
// (Agg, DayPoint, WeekdayPoint, HeatRow) so the charts need no change, but every outlet is a name from the report and
// every cell is one checklist on one day: done (Completed) or not done (Open, In Progress or Closed).
import type { Checklist } from "@/lib/types";
import type { Agg, CType, DayPoint, HeatRow, WeekdayPoint } from "@/lib/treeams-mock";
import { CTYPES, CTYPE_LABEL } from "@/lib/treeams-mock";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type RDay = { iso: string; label: string; sub: string; dow: number };
// A day cell: 1 done, 0 not done, undefined when that checklist has no mark for the day.
export type RGrid = { days: RDay[]; outlets: { name: string; days: Record<CType, 0 | 1 | undefined>[] }[] };
export type RPeriod = { key: string; label: string; from: string; to: string };

const TYPE_OF: Record<string, CType> = { Opening: "opening", Closing: "closing", Manager: "manager", Cash: "cash" };

const dayOf = (iso: string): RDay => {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { iso, label: `${d} ${MONTHS[m - 1]}`, sub: DOW[dow], dow };
};

/** Every date the report carries, newest last. */
export const datesOf = (cl: Checklist): string[] => {
  const s = new Set<string>();
  for (const o of Object.values(cl)) for (const e of Object.values(o)) for (const d of Object.keys(e.days ?? {})) s.add(d);
  return [...s].sort();
};

/** The periods to choose from: all of it, the last 7 days of the data, and each month the data touches (newest first). */
export function periodsOf(dates: string[]): RPeriod[] {
  if (!dates.length) return [];
  const last = dates[dates.length - 1];
  const t = new Date(last + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() - 6);
  const out: RPeriod[] = [{ key: "all", label: "All days loaded", from: dates[0], to: last }, { key: "d7", label: "Last 7 days", from: t.toISOString().slice(0, 10), to: last }];
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))].sort().reverse();
  for (const m of months) out.push({ key: m, label: `${MONTHS_LONG[+m.slice(5) - 1]} ${m.slice(0, 4)}`, from: m + "-01", to: m + "-31" });
  return out;
}

export function gridOf(cl: Checklist, p: RPeriod): RGrid {
  const days = datesOf(cl).filter((d) => d >= p.from && d <= p.to).map(dayOf);
  const outlets = Object.keys(cl).sort().map((name) => ({
    name,
    days: days.map((d) => {
      const c = {} as Record<CType, 0 | 1 | undefined>;
      for (const sec of Object.keys(cl[name])) {
        const t = TYPE_OF[sec];
        const s = t ? cl[name][sec].days?.[d.iso] : undefined;
        if (t && s) c[t] = s === "C" ? 1 : 0;
      }
      return c;
    }),
  }));
  return { days, outlets };
}

const zeroAgg = (): Agg => ({ done: 0, exp: 0, cells: 0, notStarted: 0, late: 0, days: 0, byType: { opening: { done: 0, exp: 0, notStarted: 0 }, closing: { done: 0, exp: 0, notStarted: 0 }, manager: { done: 0, exp: 0, notStarted: 0 }, cash: { done: 0, exp: 0, notStarted: 0 } } });

/** Add up some outlets (by position in the grid) for the checklists chosen. A checklist counts as one task, done or not. */
export function aggregate(g: RGrid, outlets: number[], types: CType[] = CTYPES): Agg {
  const a = zeroAgg();
  for (const oi of outlets)
    for (const day of g.outlets[oi].days) {
      let seen = false;
      for (const t of types) {
        const c = day[t];
        if (c === undefined) continue;
        seen = true;
        a.exp++;
        a.cells++;
        a.byType[t].exp++;
        if (c) {
          a.done++;
          a.byType[t].done++;
        } else {
          a.notStarted++;
          a.byType[t].notStarted++;
        }
      }
      if (seen) a.days++;
    }
  return a;
}

export function byDay(g: RGrid, outlets: number[], types: CType[] = CTYPES): DayPoint[] {
  return g.days.map((day, k) => {
    let done = 0, exp = 0, notStarted = 0;
    for (const oi of outlets)
      for (const t of types) {
        const c = g.outlets[oi].days[k][t];
        if (c === undefined) continue;
        exp++;
        if (c) done++;
        else notStarted++;
      }
    return { label: day.label, sub: day.sub, pct: exp ? (done / exp) * 100 : 0, notStarted };
  });
}

/** Monday first. */
export function byWeekday(g: RGrid, outlets: number[], types: CType[] = CTYPES): WeekdayPoint[] {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const t = order.map(() => ({ done: 0, exp: 0, ns: 0 }));
  g.days.forEach((day, k) => {
    const slot = t[order.indexOf(day.dow)];
    for (const oi of outlets)
      for (const ty of types) {
        const c = g.outlets[oi].days[k][ty];
        if (c === undefined) continue;
        slot.exp++;
        if (c) slot.done++;
        else slot.ns++;
      }
  });
  return order.map((dow, i) => ({ label: DOW[dow], pct: t[i].exp ? (t[i].done / t[i].exp) * 100 : 0, notStarted: t[i].ns }));
}

export const pctOf = (a: { done: number; exp: number }) => (a.exp ? (a.done / a.exp) * 100 : 0);

const heatOf = (cells: (0 | 1 | undefined)[]): HeatRow["cells"][number] => {
  const marked = cells.filter((c) => c !== undefined);
  if (!marked.length) return null;
  const done = marked.filter((c) => c === 1).length;
  return { pct: (done / marked.length) * 100, done, exp: marked.length, notStarted: marked.length - done, late: 0 };
};

/** A row for each outlet: its day by day share done, for the checklists chosen. */
export function heatByOutlet(g: RGrid, outlets: number[], types: CType[]): HeatRow[] {
  return outlets.map((oi) => ({
    key: String(oi),
    name: g.outlets[oi].name,
    pct: pctOf(aggregate(g, [oi], types)),
    cells: g.outlets[oi].days.map((day) => heatOf(types.map((t) => day[t]))),
  }));
}

/** A row for each checklist of one outlet. */
export function heatByType(g: RGrid, oi: number, types: CType[]): HeatRow[] {
  return types.map((t) => ({ key: t, name: CTYPE_LABEL[t], pct: pctOf(aggregate(g, [oi], [t])), cells: g.outlets[oi].days.map((day) => heatOf([day[t]])) }));
}
