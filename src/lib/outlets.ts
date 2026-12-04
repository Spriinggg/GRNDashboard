import type { Store } from "@/lib/types";
import { datesFor, norm, outletsOf, statusOf, toIsoDate, totVar } from "@/lib/calc";
import { NO_SPAN, inFilter, isOpen, type DateSpan, type Dow } from "@/lib/date-span";
import { outletLocations, type Region } from "@/lib/outlet-locations";

export type OutletStatus = "crit" | "warn" | "good" | "none";
export type OutletRow = {
  name: string;
  area: string;
  region: Region;
  lat: number | null;
  lng: number | null;
  ok: string;
  on: boolean;
  days: number;
  last: string | null;
  total: number; // food variance of the latest loaded day
  flagged: number; // items outside +/- RM 10 on that day
  crit: number;
  status: OutletStatus;
};

// One row for each of the 46 HQ outlets, with the figures of its latest loaded day.
// `daysSaved` is how many days each outlet has saved in Supabase (by outlet key). Not every day is loaded at once, so the count of
// days cannot come from the loaded days alone.
// `span` and `dow` narrow which days count: the latest day, the days loaded and the figures all come from the days inside them.
export function outletRows(store: Store, daysSaved?: Record<string, number>, span: DateSpan = NO_SPAN, dow: Dow = "all"): OutletRow[] {
  const narrowed = !isOpen(span) || dow !== "all";
  const os = outletsOf(store);
  const keys = Object.keys(os);
  return outletLocations.map((l) => {
    const k = keys.find((x) => os[x].name.toLowerCase() === l.name.toLowerCase());
    const base = { ...l, ok: k || norm(l.name) };
    if (!k) return { ...base, on: false, days: 0, last: null, total: 0, flagged: 0, crit: 0, status: "none" as const };
    const dates = datesFor(store, k).filter((x) => inFilter(toIsoDate(x), span, dow));
    const last = dates.slice(-1)[0];
    if (!last) return { ...base, on: false, days: 0, last: null, total: 0, flagged: 0, crit: 0, status: "none" as const };
    const d = store[k + "|" + last];
    const items = d.items ?? [];
    const crit = items.filter((i) => statusOf(i)[0] === "crit").length;
    const warn = items.filter((i) => statusOf(i)[0] === "warn").length;
    return {
      ...base,
      on: true,
      days: narrowed ? dates.length : Math.max(os[k].dates.length, daysSaved?.[k] ?? 0),
      last,
      total: totVar(d),
      flagged: items.filter((i) => statusOf(i)[0] !== "good").length,
      crit,
      status: crit ? "crit" : warn ? "warn" : "good",
    };
  });
}
