// SAMPLE DATA for the Overview drill-down design. Nothing here comes from Supabase or from real POS files.
// Every figure is generated from the outlet name and the date, so the same click always shows the same numbers.
// When the backend is ready, replace the row builders at the bottom with queries and keep the Row shape.
import { SHOW_SAMPLE } from "@/lib/flags";
import { outletLocations, type Region } from "@/lib/outlet-locations";
import { fromIso, spanText, toIso } from "@/lib/date-span";
import type { DateSpan } from "@/lib/date-span";
import { realDayTotal, realHours, salesVersion } from "@/lib/real-sales";
import { FIRST_YEAR, addDaysIso, calendarMonth, isoOfDay, latestDay, monthIndex, monthLabel, monthName, monthTicks } from "@/lib/today";

export type Metric = "sales" | "pizzas";
export type Level = "network" | "outlet" | "month" | "day";
export type PeriodKey = string; // "mtd", "ytd" or a month such as "m9" for October 2026 and "m12" for January 2027

// The latest day is today, so the calendars and the "month to date" periods run up to today and not to a day typed into the code. A day with
// no file yet simply has no figures.
const LATEST = latestDay();
export const LAST_M = LATEST.m; // month of the latest day, counted from January 2026 (12 is January 2027, see today.ts)
export const LAST_D = LATEST.d;
export const IDEAL_FC = 30; // ideal food cost, % of sales
// The month charts show the last 12 months, so in January they do not start again from a single bar.
export const TREND_FROM = Math.max(0, LAST_M - 11);
export const TREND_MONTHS = Array.from({ length: LAST_M - TREND_FROM + 1 }, (_, i) => TREND_FROM + i);
export const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export { REGION_LABEL } from "@/lib/outlet-locations";

export const HOURS = Array.from({ length: 13 }, (_, i) => i + 10); // 10am to 10pm
export const hourLabel = (h: number) => (h === 0 ? "12am" : h === 12 ? "12pm" : h > 12 ? `${h - 12}pm` : `${h}am`);

// A small deterministic random number in [0, 1) for a given text.
export function rnd(s: string): number {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) {
    x ^= s.charCodeAt(i);
    x = Math.imul(x, 16777619);
  }
  x ^= x >>> 13;
  x = Math.imul(x, 0x5bd1e995);
  x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}

export type Profile = { name: string; area: string; region: Region; base: number; price: number; open: number; fcBias: number };
export const OUTLETS: Profile[] = outletLocations.map((l) => ({
  name: l.name,
  area: l.area,
  region: l.region,
  base: 1700 + rnd("b" + l.name) * 3100, // typical weekday sales in RM
  price: 16.5 + rnd("p" + l.name) * 3, // average RM per pizza
  open: SHOW_SAMPLE && rnd("o" + l.name) < 0.14 ? 2 + Math.floor(rnd("om" + l.name) * 7) : 0, // a few outlets opened during the year (sample only)
  fcBias: (rnd("f" + l.name) - 0.5) * 5,
}));
const byName = (n: string) => OUTLETS.find((o) => o.name === n)!;

const SEASON = [0.96, 0.92, 1.1, 1.02, 1, 0.98, 0.97, 1, 1.03, 1.04, 1.08, 1.1];
const DOW_F = [1.15, 0.85, 0.85, 0.9, 0.95, 1.2, 1.35];
const PROFILE = [2, 5, 10, 11, 7, 4, 4, 7, 11, 13, 11, 7, 3]; // share of the day by hour: lunch and dinner peaks
const WEEKEND_ADJ = [1, 1, 1.2, 1.25, 1.15, 1, 1, 1, 1.05, 1.1, 1.1, 1, 1];

export const dim = (m: number) => new Date(Date.UTC(FIRST_YEAR, m + 1, 0)).getUTCDate();
export const lastDay = (m: number) => (m === LAST_M ? LAST_D : dim(m));
const dowOf = (m: number, d: number) => new Date(Date.UTC(FIRST_YEAR, m, d)).getUTCDay();
export const dayLong = (m: number, d: number) => `${DOW[dowOf(m, d)]} ${d} ${monthName(m)}`;

function daySales(o: Profile, m: number, d: number): number {
  const real = realDayTotal(o.name, m, d); // an uploaded day gives its real net sales, whatever the flag says
  if (real !== null) return real; // not rounded, so the sums match the files to the sen
  if (!SHOW_SAMPLE || m < o.open) return 0; // without the flag every generated figure is 0, so the pages draw empty until real data is loaded
  const ramp = m === o.open ? 0.7 : 1;
  return Math.round(o.base * DOW_F[dowOf(m, d)] * SEASON[calendarMonth(m)] * (1 + m * 0.012) * ramp * (0.86 + rnd(`d${o.name}${m}-${d}`) * 0.28));
}

const memo = new Map<string, number>();
export function sumDays(o: Profile, m: number, d1: number, d2: number): number {
  const k = `${salesVersion()}|${o.name}|${m}|${d1}|${d2}`; // the version drops the remembered sums when new sales are uploaded
  let v = memo.get(k);
  if (v === undefined) {
    v = 0;
    for (let d = d1; d <= d2; d++) v += daySales(o, m, d);
    memo.set(k, v);
  }
  return v;
}

export const fcPct = (o: Profile, m: number) => +(29.5 + (rnd(`fc${o.name}${m}`) - 0.5) * 3 + o.fcBias).toFixed(1);
const conv = (o: Profile, metric: Metric, sales: number) => (metric === "sales" ? sales : Math.round(sales / o.price));

export function hourSales(o: Profile, m: number, d: number): number[] {
  if (!SHOW_SAMPLE) return HOURS.map(() => 0); // no file gives sales by hour, so without the flag the hours stay empty
  const total = daySales(o, m, d);
  const weekend = [0, 5, 6].includes(dowOf(m, d));
  const w = HOURS.map((h, i) => PROFILE[i] * (weekend ? WEEKEND_ADJ[i] : 1) * (0.82 + rnd(`h${o.name}${m}-${d}-${h}`) * 0.36));
  const sum = w.reduce((a, b) => a + b, 0);
  const out = w.map((x) => Math.floor((total * x) / sum));
  out[w.indexOf(Math.max(...w))] += total - out.reduce((a, b) => a + b, 0);
  return out;
}

// ---- Periods for the network view -------------------------------------------------------------------------------
export type Range = [m: number, d1: number, d2: number];
export type Period = { key: PeriodKey; label: string; prevLabel: string; ranges: Range[]; prev: Range[] | null };
const whole = (m: number): Range => [m, 1, lastDay(m)];
// Yesterday, the day before today (the last day of the month before when today is the 1st). Empty on the first day of the data.
export const YESTERDAY: Range[] = LAST_D > 1 ? [[LAST_M, LAST_D - 1, LAST_D - 1]] : LAST_M > 0 ? [[LAST_M - 1, dim(LAST_M - 1), dim(LAST_M - 1)]] : [];
// Today, month to date, year to date (from January of this year), then the last 12 finished months, newest first.
export const PERIODS: Period[] = [
  { key: "today", label: `Today (${LAST_D} ${monthName(LAST_M)})`, prevLabel: "yesterday", ranges: [[LAST_M, LAST_D, LAST_D]], prev: YESTERDAY.length ? YESTERDAY : null },
  { key: "mtd", label: `Month to date (${monthName(LAST_M)})`, prevLabel: LAST_M > 0 ? `same days in ${monthName(LAST_M - 1)}` : "", ranges: [[LAST_M, 1, LAST_D]], prev: LAST_M > 0 ? [[LAST_M - 1, 1, Math.min(LAST_D, dim(LAST_M - 1))]] : null },
  { key: "ytd", label: "Year to date", prevLabel: "", ranges: Array.from({ length: calendarMonth(LAST_M) + 1 }, (_, i) => whole(LAST_M - calendarMonth(LAST_M) + i)), prev: null },
  ...Array.from({ length: Math.min(LAST_M, 12) }, (_, i): Period => {
    const m = LAST_M - 1 - i;
    return { key: `m${m}`, label: monthLabel(m), prevLabel: m > 0 ? monthName(m - 1) : "", ranges: [whole(m)], prev: m > 0 ? [whole(m - 1)] : null };
  }),
];
// ---- Dates chosen on a calendar -----------------------------------------------------------------------------------
// A period can also be any dates picked on the calendar. Its key is "c:" and the two dates ("c:2026-11-03..2026-11-20"), so every function that
// takes a period key works for it without change. Its earlier period is the same number of days ending the day before, or none when that
// would start before the data. The data runs from 1 Jan 2026 to the latest day (LAST_M, LAST_D), so a pick beyond it is cut to it.
export const PERIOD_MIN = new Date(FIRST_YEAR, 0, 1);
export const PERIOD_MAX = new Date(FIRST_YEAR, LAST_M, LAST_D);

/** The first and last day of a list of month ranges, as a date span. */
export function spanOfRanges(ranges: Range[]): DateSpan {
  if (!ranges.length) return { from: "", to: "" };
  const first = ranges.reduce((a, r) => (r[0] * 100 + r[1] < a[0] * 100 + a[1] ? r : a));
  const last = ranges.reduce((a, r) => (r[0] * 100 + r[2] > a[0] * 100 + a[2] ? r : a));
  return { from: isoOfDay(first[0], first[1]), to: isoOfDay(last[0], last[2]) };
}

/** A date span cut to the days that have data and split by month. */
export function rangesOfSpan(s: DateSpan): Range[] {
  const from = fromIso(s.from);
  const to = fromIso(s.to);
  const a = from < PERIOD_MIN ? PERIOD_MIN : from;
  const b = to > PERIOD_MAX ? PERIOD_MAX : to;
  if (a > b) return [];
  const out: Range[] = [];
  const first = monthIndex(a.getFullYear(), a.getMonth());
  const last = monthIndex(b.getFullYear(), b.getMonth());
  for (let m = first; m <= last; m++) out.push([m, m === first ? a.getDate() : 1, m === last ? b.getDate() : dim(m)]);
  return out;
}

export const customKey = (s: DateSpan): PeriodKey => `c:${s.from}..${s.to}`;

/** The latest day (today) as "YYYY-MM-DD". */
export const LATEST_ISO = isoOfDay(LAST_M, LAST_D);
/** The dates every page opens on: today only. */
export const TODAY_SPAN: DateSpan = { from: LATEST_ISO, to: LATEST_ISO };
/** The period every page opens on (and goes back to on Clear): today only. */
export const DEFAULT_PERIOD: PeriodKey = "today";
/** The last `n` days up to and including today, split by month (a week can start in the month before). */
/** The days from `from` back to `to` back from today (6 and 0 is the last 7 days, 13 and 7 the 7 days before), split by month. */
export const daysBackRanges = (from: number, to: number): Range[] => rangesOfSpan({ from: addDaysIso(LATEST_ISO, -from), to: addDaysIso(LATEST_ISO, -to) });
export const lastDaysRanges = (n: number): Range[] => daysBackRanges(n - 1, 0);
// The month before, and the one before that, for the quick periods of the sample pages. Empty when the data does not go back that far.
const wholeOf = (m: number): Range[] => (m >= 0 ? [[m, 1, dim(m)]] : []);
export const PM_RANGES = wholeOf(LAST_M - 1);
export const PPM_RANGES = wholeOf(LAST_M - 2);
export const PM_LABEL = LAST_M > 0 ? monthLabel(LAST_M - 1) : "";
export const PPM_LABEL = LAST_M > 1 ? monthName(LAST_M - 2) : "";
/** The same days of the month before, for month to date. */
export const MTD_PREV: Range[] = LAST_M > 0 ? [[LAST_M - 1, 1, Math.min(LAST_D, dim(LAST_M - 1))]] : [];
export const MTD_PREV_LABEL = LAST_M > 0 ? `same days in ${monthName(LAST_M - 1)}` : "";
const customCache = new Map<string, Period>(); // the same object each time, so a page's useMemo on the period does not run again
function customPeriod(key: PeriodKey): Period {
  const hit = customCache.get(key);
  if (hit) return hit;
  const [from, to] = key.slice(2).split("..");
  const a = fromIso(from);
  const n = Math.round((fromIso(to).getTime() - a.getTime()) / 86_400_000) + 1;
  const prevTo = new Date(a.getFullYear(), a.getMonth(), a.getDate() - 1);
  const prevFrom = new Date(prevTo.getFullYear(), prevTo.getMonth(), prevTo.getDate() - (n - 1));
  const prevSpan = { from: toIso(prevFrom), to: toIso(prevTo) };
  const prev = prevFrom >= PERIOD_MIN ? rangesOfSpan(prevSpan) : [];
  const p: Period = { key, label: spanText({ from, to }), prevLabel: prev.length ? spanText(prevSpan) : "", ranges: rangesOfSpan({ from, to }), prev: prev.length ? prev : null };
  customCache.set(key, p);
  return p;
}

export const periodOf = (key: PeriodKey): Period => (key.startsWith("c:") ? customPeriod(key) : (PERIODS.find((p) => p.key === key) ?? PERIODS[0]));

/** The periods above as dates, for a calendar's quick buttons. */
export const PERIOD_PRESETS = PERIODS.map((p) => ({ key: p.key, label: p.label, span: spanOfRanges(p.ranges) }));
/** The key for dates picked on the calendar: a ready-made period when they are exactly its dates, otherwise a custom one. */
export const periodKeyOfSpan = (s: DateSpan): PeriodKey => PERIOD_PRESETS.find((p) => p.span.from === s.from && p.span.to === s.to)?.key ?? customKey(s);

const rangeValue = (o: Profile, ranges: Range[], metric: Metric) => ranges.reduce((s, [m, a, b]) => s + conv(o, metric, sumDays(o, m, a, b)), 0);
function rangeFc(o: Profile, ranges: Range[]): number | null {
  if (!SHOW_SAMPLE) return null; // food cost comes from the stock files, not from sales, so it stays empty until those are read
  let w = 0, s = 0;
  for (const [m, a, b] of ranges) {
    const v = sumDays(o, m, a, b);
    w += v;
    s += v * fcPct(o, m);
  }
  return w ? +(s / w).toFixed(1) : null;
}

// ---- Rows the page draws ----------------------------------------------------------------------------------------
export type Row = {
  key: string;
  label: string;
  sub?: string;
  value: number;
  delta: number | null; // change against the comparison named by the page (a fraction, 0.04 = +4%)
  fc: number | null; // food cost, % of sales
  share: number; // 0 to 1 of the total on screen
  strong: boolean; // drawn at full strength; the rest are softer
};

function finish(rows: Omit<Row, "share">[]): Row[] {
  const total = rows.reduce((s, r) => s + r.value, 0) || 1;
  return rows.map((r) => ({ ...r, share: r.value / total }));
}
const change = (v: number, p: number) => (p > 0 ? (v - p) / p : null);

export function networkRows(region: "all" | Region, period: PeriodKey, metric: Metric): Row[] {
  const p = periodOf(period);
  const rows = OUTLETS.filter((o) => region === "all" || o.region === region).map((o) => {
    const value = rangeValue(o, p.ranges, metric);
    const prev = p.prev ? rangeValue(o, p.prev, metric) : 0;
    return { key: o.name, label: o.name, sub: o.area, value, delta: p.prev ? change(value, prev) : null, fc: rangeFc(o, p.ranges), strong: true };
  });
  return finish(rows.filter((r) => !SHOW_SAMPLE || r.value > 0).sort((a, b) => b.value - a.value));
}

export function outletRows(name: string, metric: Metric): Row[] {
  const o = byName(name);
  const rows: Omit<Row, "share">[] = [];
  const ticks = monthTicks(TREND_MONTHS);
  for (const [i, m] of TREND_MONTHS.entries()) {
    if (m < o.open) continue;
    const days = lastDay(m);
    const v = sumDays(o, m, 1, days);
    const pv = m - 1 >= o.open ? sumDays(o, m - 1, 1, lastDay(m - 1)) : 0;
    rows.push({
      key: String(m),
      label: ticks[i],
      sub: m === LAST_M ? `to ${LAST_D} ${monthName(m)}` : undefined,
      value: conv(o, metric, v),
      delta: pv > 0 ? change(v / days, pv / lastDay(m - 1)) : null, // daily average, so a part month is fair
      fc: SHOW_SAMPLE && v > 0 ? fcPct(o, m) : null,
      strong: m !== LAST_M,
    });
  }
  return finish(rows);
}

export function monthRows(name: string, m: number, metric: Metric): Row[] {
  const o = byName(name);
  const rows: Omit<Row, "share">[] = [];
  for (let d = 1; d <= lastDay(m); d++) {
    const v = daySales(o, m, d);
    const pv = d > 7 ? daySales(o, m, d - 7) : 0;
    rows.push({ key: String(d), label: String(d), sub: DOW[dowOf(m, d)], value: conv(o, metric, v), delta: change(v, pv), fc: null, strong: [0, 5, 6].includes(dowOf(m, d)) });
  }
  return finish(rows);
}

export function hourRows(name: string, m: number, d: number, metric: Metric): Row[] {
  const o = byName(name);
  const vals = hourSales(o, m, d);
  const peak = [...vals].sort((a, b) => b - a)[2] ?? 0;
  return finish(HOURS.map((h, i) => ({ key: String(h), label: hourLabel(h), value: conv(o, metric, vals[i]), delta: null, fc: null, strong: vals[i] >= peak })));
}

// The hours of one day from the real Grab, Shopee and FoodPanda orders (the only files that name a time of day). It lists the hours from the first
// to the last that had an order, so a quiet hour between them shows as 0. An empty list means no file with order times was uploaded.
export function realHourRows(name: string, m: number, d: number): Row[] {
  const hrs = realHours(name, m, d);
  if (!hrs) return [];
  const first = hrs.findIndex((v) => v > 0);
  if (first < 0) return [];
  const last = hrs.length - 1 - [...hrs].reverse().findIndex((v) => v > 0);
  const vals = hrs.slice(first, last + 1);
  const peak = [...vals].sort((a, b) => b - a)[2] ?? 0;
  return finish(vals.map((v, i) => ({ key: String(first + i), label: hourLabel(first + i), value: v, delta: null, fc: null, strong: v >= peak })));
}

// ---- Trend by month, for the line chart ---------------------------------------------------------------------------
export type TrendPoint = { month: number; label: string; total: number; [outlet: string]: number | string | null };

// Average per day for each month, so a part month is not drawn as a drop. null before an outlet opened.
export function trendRows(names: string[], metric: Metric): TrendPoint[] {
  const out: TrendPoint[] = [];
  const ticks = monthTicks(TREND_MONTHS);
  for (const [i, m] of TREND_MONTHS.entries()) {
    const days = lastDay(m);
    const p: TrendPoint = { month: m, label: ticks[i], total: 0 };
    let total = 0;
    for (const n of names) {
      const o = byName(n);
      const v = m < o.open ? null : Math.round(conv(o, metric, sumDays(o, m, 1, days)) / days);
      p[n] = v;
      total += v ?? 0;
    }
    p.total = total;
    out.push(p);
  }
  return out;
}
