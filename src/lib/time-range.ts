// The time of day a page looks at, in whole hours of a 24-hour day. `from` is the first hour taken in (0 to 23) and `to` is where it
// stops (1 to 24, the hour itself is not taken in), so 08:00 to 12:00 is the hours 8, 9, 10 and 11. It imports nothing, so it can be
// tested on its own (tests/time-range.test.ts).

export type TimeRange = { from: number; to: number };
export const FULL_DAY: TimeRange = { from: 0, to: 24 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));

/** A range from two hours. An end that is not after the start is moved to one hour after it. */
export function makeRange(from: number, to: number): TimeRange {
  const f = clamp(from, 0, 23);
  const t = clamp(to, 0, 24);
  return { from: f, to: t > f ? t : f + 1 };
}

export const isFullDay = (r: TimeRange) => r.from <= 0 && r.to >= 24;
/** Is this hour (0 to 23) inside the range? */
export const hourIn = (hour: number, r: TimeRange) => hour >= r.from && hour < r.to;

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;
export const timeText = (r: TimeRange) => (isFullDay(r) ? "All day" : `${hh(r.from)} to ${hh(r.to)}`);
export const hourLabel = hh;
