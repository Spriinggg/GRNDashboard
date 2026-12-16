import type { Day } from "@/lib/types";

// The pages that draw only sales, channels and platforms. They read the short copy of every day (day_slim, about 18 MB for every day) instead of the
// full days (337 MB). Exact paths: "/sales/items" reads its own tables and is not one of them.
// "/pnl" (the cost of food comes from the _food numbers of each short day) and "/upload" (the table needs only _hasMv, _nItems and _nGrns) use the short copy too.
export const SLIM_PAGES = ["/sales", "/sales/by-channel", "/sales/by-outlet", "/pnl", "/upload"];

// The switch. Slim loading is on unless NEXT_PUBLIC_SLIM_PAGES is set to "off", which sends every page back to reading the full days as before.
export const SLIM_PAGES_ON = process.env.NEXT_PUBLIC_SLIM_PAGES !== "off";

// The list of saved days (id, outlet, date, number of stock counts) is read from the short day_summary table instead of the big datasets table.
// Reading it from datasets opens the whole data column of every day (about 7 seconds a page of 1000 rows at 8,000 deep, 15 seconds at 16,000, past
// the 8 second limit). It stays on unless NEXT_PUBLIC_FAST_INDEX is "off", and it falls back to the old read by itself when the two tables disagree.
export const FAST_INDEX_ON = process.env.NEXT_PUBLIC_FAST_INDEX !== "off";

export const isSlimPage = (pathname: string): boolean => SLIM_PAGES_ON && SLIM_PAGES.includes(pathname.replace(/\/+$/, "") || "/");

// The pages that work on the range of dates the person picks (and the range before it) and on nothing else, so they read only those days and do not wait for every
// day: the Dashboard, Food variance and Outlets. They open as soon as the latest week and each outlet's latest day are in, and read the dates chosen themselves, showing the new figures
// when those days have arrived. NEXT_PUBLIC_DASH_BY_RANGE=off sends them back to waiting for every day.
// "/outlets" is written but switched off here: its parity test has not passed yet (see SPEED_REPORT.md section 11). Add "/outlets" back once it does.
export const RANGE_PAGES = ["/", "/variance", "/variance/anomalies", "/outlets"];
export const RANGE_PAGES_ON = process.env.NEXT_PUBLIC_DASH_BY_RANGE !== "off";
export const isRangePage = (pathname: string): boolean => RANGE_PAGES_ON && RANGE_PAGES.includes(pathname.replace(/\/+$/, "") || "/");

/** A short copy of a day (no stock movement, no stock count). It must never be saved, and a page that needs the stock figures must wait for the full day. */
export const isSlim = (d: Day | undefined): boolean => d?._tier === "slim";

// Pages that use none of the saved days (item sales reads its own tables; Labour is drawn from its own data), so they open at once and ask for no day.
export const OWN_DATA_PAGES = ["/sales/items", "/labor"];
export const isOwnDataPage = (pathname: string): boolean => OWN_DATA_PAGES.some((p) => pathname === p || pathname.startsWith(p + "/"));
