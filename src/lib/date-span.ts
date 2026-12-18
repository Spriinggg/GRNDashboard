// A range of dates written as "YYYY-MM-DD". An empty string means "no limit" on that side, so a range can be
// open at one end ("up to 25 Nov 2026"). Used by the date filters.
import { addDaysIso, firstOfMonthIso, todayIso } from "@/lib/today";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "2026-11-24" to "24 Nov 2026"
export const formatDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MON[m - 1]} ${y}`;
};

export type DateSpan = { from: string; to: string };
export const NO_SPAN: DateSpan = { from: "", to: "" };

export const isOpen = (s: DateSpan) => s.from === "" && s.to === "";
export const inSpan = (value: string, s: DateSpan) => (s.from === "" || value >= s.from) && (s.to === "" || value <= s.to);

// Local dates, so a day never slips by one because of the time zone.
export const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const fromIso = (iso: string) => new Date(`${iso}T00:00:00`);

// "18 to 20 Nov 2026" when both ends are in one month, "28 Oct to 3 Nov 2026" in one year, otherwise two full dates.
function bothEnds(from: string, to: string) {
  if (from === to) return formatDate(to);
  const a = fromIso(from);
  const b = fromIso(to);
  if (a.getFullYear() !== b.getFullYear()) return `${formatDate(from)} to ${formatDate(to)}`;
  if (a.getMonth() === b.getMonth()) return `${a.getDate()} to ${formatDate(to)}`;
  return `${a.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} to ${formatDate(to)}`;
}

export const spanText = (s: DateSpan) =>
  s.from && s.to ? bothEnds(s.from, s.to) : s.to ? `up to ${formatDate(s.to)}` : s.from ? `from ${formatDate(s.from)}` : "any date";

// A day-of-week filter that sits alongside a DateSpan. Weekend is Saturday and Sunday; weekday is Monday to Friday.
export type Dow = "all" | "weekday" | "weekend";
export const isWeekend = (iso: string) => {
  const d = fromIso(iso).getDay(); // 0 Sun … 6 Sat
  return d === 0 || d === 6;
};
export const inDow = (iso: string, dow: Dow) => dow === "all" || (dow === "weekend" ? isWeekend(iso) : !isWeekend(iso));
// Range and day-of-week together: the one predicate a page filters its days with.
export const inFilter = (iso: string, s: DateSpan, dow: Dow = "all") => inSpan(iso, s) && inDow(iso, dow);
export const dowText = (dow: Dow) => (dow === "weekday" ? "Weekdays" : dow === "weekend" ? "Weekends" : "All days");

// The dates a page with real files opens on: today only. "Clear" on these pages shows every day.
export const todaySpan = (): DateSpan => {
  const t = todayIso();
  return { from: t, to: t };
};
// The quick buttons of a date filter on those pages, counted back from today.
export const datePresets = (): { key: string; label: string; span: DateSpan }[] => {
  const t = todayIso();
  return [
    { key: "all", label: "All", span: NO_SPAN },
    { key: "today", label: "Today", span: { from: t, to: t } },
    { key: "d7", label: "Last 7 days", span: { from: addDaysIso(t, -6), to: t } },
    { key: "mtd", label: "This month", span: { from: firstOfMonthIso(t), to: t } },
  ];
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The dates in a link such as "?from=2026-04-01&to=2026-04-30", or null when the link has no valid pair. Used to open a page on given dates. */
export const spanFromQuery = (search: string): DateSpan | null => {
  const q = new URLSearchParams(search);
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  return ISO_DAY.test(from) && ISO_DAY.test(to) && from <= to ? { from, to } : null;
};
/** The same dates as a query string, to put on a link. */
export const spanQuery = (s: DateSpan) => (isOpen(s) ? "" : `?from=${s.from}&to=${s.to}`);
