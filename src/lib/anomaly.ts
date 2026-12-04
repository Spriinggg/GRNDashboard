// Figures for the chart of counts that were left out because they were RM 1,000 or more away in one day (see variance-guard.ts).
// It imports nothing, so it can be tested on its own (tests/anomaly.test.ts).

/** One left-out line: an item at an outlet on a day, with how far it was from what the system expects (RM, negative is short). */
export type FlaggedLine = { outlet: string; ok: string; item: string; code: string; iso: string; rm: number };

export type DayBar = { iso: string; normal: number; flagged: number; flaggedShort: number; flaggedOver: number; lines: number };

/**
 * One bar for each day. `normal` is what was short that day (every counted item under what the system expects) without the left-out
 * lines. `flagged` is the size of the left-out lines that day (short and over added as plain amounts, because either way it is a
 * count to check). `cellVals[i][k]` is the value of item i on day k, null where nobody counted.
 */
export function dayBars(days: string[], cellVals: (number | null)[][], lines: FlaggedLine[]): DayBar[] {
  const at = new Map(days.map((iso, k) => [iso, k]));
  const bars: DayBar[] = days.map((iso) => ({ iso, normal: 0, flagged: 0, flaggedShort: 0, flaggedOver: 0, lines: 0 }));
  for (const vals of cellVals) {
    vals.forEach((v, k) => {
      if (v !== null && v < 0 && bars[k]) bars[k].normal -= v;
    });
  }
  for (const l of lines) {
    const k = at.get(l.iso);
    if (k === undefined) continue;
    const b = bars[k];
    b.flagged += Math.abs(l.rm);
    if (l.rm < 0) b.flaggedShort += -l.rm;
    else b.flaggedOver += l.rm;
    b.lines++;
  }
  return bars;
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export type TimelinePoint = { iso: string; sys: number; phys: number };

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/** What the system held and what was counted for one item on each day it was counted, oldest first. `around` keeps only the days within `spanDays` of a date. */
export function timeline(
  days: { iso: string; items?: { code: string; sys: number; phys: number }[] | null }[],
  code: string,
  opts: { around?: string; spanDays?: number } = {},
): TimelinePoint[] {
  const out: TimelinePoint[] = [];
  for (const d of days) {
    const it = d.items?.find((x) => x.code === code);
    if (!it) continue;
    if (opts.around && Math.abs(dayNumber(d.iso) - dayNumber(opts.around)) > (opts.spanDays ?? 14)) continue;
    out.push({ iso: d.iso, sys: it.sys, phys: it.phys });
  }
  return out.sort((a, b) => a.iso.localeCompare(b.iso));
}
