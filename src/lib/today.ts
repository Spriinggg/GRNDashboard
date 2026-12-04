// Today's date for the date filters. Every page opens on today, and the calendars run up to today, instead of a day typed into the code.
// This file imports nothing, so it can be tested on its own (tests/today.test.ts).

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** Today as "YYYY-MM-DD" in the computer's own time zone, so a day never slips because of UTC. */
export const todayIso = (now: Date = new Date()) => isoOf(now.getFullYear(), now.getMonth(), now.getDate());

/** The latest day of the data year: today, or the end (or start) of that year when today falls outside it. `m` is 0-based. */
export function latestDay(year: number, now: Date = new Date()): { m: number; d: number } {
  if (now.getFullYear() > year) return { m: 11, d: 31 };
  if (now.getFullYear() < year) return { m: 0, d: 1 };
  return { m: now.getMonth(), d: now.getDate() };
}

/** A date moved by some days (negative goes back), as "YYYY-MM-DD". */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(y, m - 1, d + days);
  return isoOf(t.getFullYear(), t.getMonth(), t.getDate());
}

/** The first day of the month a date is in. */
export const firstOfMonthIso = (iso: string) => `${iso.slice(0, 7)}-01`;

/** The whole month before the one a date is in. */
export function previousMonthIso(iso: string): { from: string; to: string } {
  const [y, m] = iso.split("-").map(Number);
  const first = new Date(y, m - 2, 1);
  const last = new Date(y, m - 1, 0);
  return { from: isoOf(first.getFullYear(), first.getMonth(), 1), to: isoOf(last.getFullYear(), last.getMonth(), last.getDate()) };
}
