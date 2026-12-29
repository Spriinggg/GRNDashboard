// Today's date for the date filters. Every page opens on today, and the calendars run up to today, instead of a day typed into the code.
// This file imports nothing, so it can be tested on its own (tests/today.test.ts).

const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** Today as "YYYY-MM-DD" in the computer's own time zone, so a day never slips because of UTC. */
export const todayIso = (now: Date = new Date()) => isoOf(now.getFullYear(), now.getMonth(), now.getDate());

// ---- Months counted from the start of the data ---------------------------------------------------------------------
// The sales pages name a month by one number that goes on counting over the years: 0 is January 2026, 11 is December 2026, 12 is January 2027.
// `new Date(FIRST_YEAR, 12, 5)` is 5 January 2027 as well, so such a number can go straight into a Date.
/** The first year with data. No page goes back further. */
export const FIRST_YEAR = 2026;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The month number of a year and a calendar month (0 to 11). Below 0 is before the data starts. */
export const monthIndex = (year: number, month: number) => (year - FIRST_YEAR) * 12 + month;
export const yearOfMonth = (m: number) => FIRST_YEAR + Math.floor(m / 12);
/** The calendar month, 0 to 11. */
export const calendarMonth = (m: number) => ((m % 12) + 12) % 12;
/** "Jan" */
export const monthName = (m: number) => MON[calendarMonth(m)];
/** "Jan 2027" */
export const monthLabel = (m: number) => `${monthName(m)} ${yearOfMonth(m)}`;
/** A day of such a month as "YYYY-MM-DD". */
export const isoOfDay = (m: number, d: number) => isoOf(yearOfMonth(m), calendarMonth(m), d);

/** The names under the bars of a month chart: "Jan" while the months are in one year, "Jan 27" when they cross into another. */
export function monthTicks(months: number[]): string[] {
  const oneYear = new Set(months.map(yearOfMonth)).size <= 1;
  return months.map((m) => (oneYear ? monthName(m) : `${monthName(m)} ${String(yearOfMonth(m)).slice(2)}`));
}
/** The title of a month axis: "Month, 2026", or "Month, Feb 2026 to Jan 2027" when the months cross into another year. */
export const monthAxisTitle = (first: number, last: number) =>
  yearOfMonth(first) === yearOfMonth(last) ? `Month, ${yearOfMonth(last)}` : `Month, ${monthLabel(first)} to ${monthLabel(last)}`;

/** Today as a month number and a day. Before the data starts it is the first day of the data. */
export function latestDay(now: Date = new Date()): { m: number; d: number } {
  const m = monthIndex(now.getFullYear(), now.getMonth());
  return m < 0 ? { m: 0, d: 1 } : { m, d: now.getDate() };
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
