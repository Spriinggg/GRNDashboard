// Figures for the anomaly dashboard: totals, groups and time buckets of the counts that were flagged as likely data entry mistakes.
// It imports nothing, so it can be tested on its own (tests/anomaly-stats.test.ts).

type Row = { ok: string; code: string; iso: string; rm: number };

export function summarize(rows: Row[]) {
  let short = 0, over = 0;
  const outlets = new Set<string>();
  const items = new Set<string>();
  for (const r of rows) {
    if (r.rm < 0) short -= r.rm;
    else over += r.rm;
    outlets.add(r.ok);
    items.add(r.code);
  }
  return { count: rows.length, short, over, net: over - short, outlets: outlets.size, items: items.size };
}

export type Group = { key: string; label: string; count: number; short: number; over: number; size: number };

/** The groups of rows with the most RM in them (short and over added as plain amounts), largest first. */
export function groupTop<T extends { rm: number }>(rows: T[], keyOf: (t: T) => string, labelOf: (t: T) => string, n = 10): Group[] {
  const m = new Map<string, Group>();
  for (const r of rows) {
    const key = keyOf(r);
    const g = m.get(key) ?? { key, label: labelOf(r), count: 0, short: 0, over: 0, size: 0 };
    g.count++;
    if (r.rm < 0) g.short -= r.rm;
    else g.over += r.rm;
    g.size += Math.abs(r.rm);
    m.set(key, g);
  }
  return [...m.values()].sort((a, b) => b.size - a.size || a.label.localeCompare(b.label)).slice(0, n);
}

export type Unit = "day" | "week" | "month";

const parts = (iso: string) => iso.split("-").map(Number);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The bucket a day falls in: the day, the Monday of its week, or its month ("YYYY-MM"). */
export function periodKey(iso: string, unit: Unit): string {
  if (unit === "day") return iso;
  if (unit === "month") return iso.slice(0, 7);
  const [y, m, d] = parts(iso);
  const t = new Date(Date.UTC(y, m - 1, d));
  const back = (t.getUTCDay() + 6) % 7; // days since Monday
  t.setUTCDate(t.getUTCDate() - back);
  return t.toISOString().slice(0, 10);
}

/** How many days the dates cover decides the bucket, so a chart never has too many or too few bars. */
export function chooseUnit(days: number): Unit {
  return days <= 45 ? "day" : days <= 200 ? "week" : "month";
}

export function periodLabel(key: string, unit: Unit): string {
  if (unit === "month") return `${MON[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`;
  const [, m, d] = parts(key);
  return unit === "week" ? `Week of ${d} ${MON[m - 1]}` : `${d} ${MON[m - 1]}`;
}

export type PeriodBar = { key: string; short: number; over: number; count: number };

export function byPeriod(rows: Row[], unit: Unit): PeriodBar[] {
  const m = new Map<string, PeriodBar>();
  for (const r of rows) {
    const key = periodKey(r.iso, unit);
    const b = m.get(key) ?? { key, short: 0, over: 0, count: 0 };
    b.count++;
    if (r.rm < 0) b.short -= r.rm;
    else b.over += r.rm;
    m.set(key, b);
  }
  return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
}
