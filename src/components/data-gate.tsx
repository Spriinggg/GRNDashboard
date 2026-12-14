"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useData } from "@/components/data-provider";
import { PageSkeleton } from "@/components/page-skeleton";
import { NO_SPAN } from "@/lib/date-span";

// Pages that can be drawn from the short day summary (day_summary) instead of every full day.
const SUMMARY_PAGES = ["/discipline"];
// Pages that read their own data from Supabase and use none of the saved days (item sales reads item_sales_page and item_baskets_page). They open at once.
const OWN_DATA_PAGES = ["/sales/items"];

// Shows the skeleton, dimmed, with the loading ring in the middle until every saved day has arrived, so no page is ever drawn half
// filled and then jumps (303 outlet days, then 12,995). It stays out of the way afterwards: a later fetch does not bring it back.
// The one exception is a page in SUMMARY_PAGES while the summary is complete: it needs only the short rows, so it opens as soon as they are
// read. If the summary table is missing, out of date or fails, the gate waits for every full day exactly as before.
export function DataGate({ children }: { children: React.ReactNode }) {
  const { load, ensureRange, ensureSummary, daySummary } = useData();
  const pathname = usePathname();
  const [allDone, setAllDone] = useState(false);
  const firstDone = load.stage === "done";
  const summaryPage = SUMMARY_PAGES.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const ownData = OWN_DATA_PAGES.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const summaryKnown = daySummary.status !== "idle" && daySummary.status !== "loading";
  const summaryReady = summaryPage && daySummary.status === "ready";

  useEffect(() => {
    if (firstDone && summaryPage) void ensureSummary();
  }, [firstDone, summaryPage, ensureSummary]);

  useEffect(() => {
    if (ownData || !firstDone || allDone) return;
    if (summaryPage && !summaryKnown) return; // wait until it is known whether the summary can stand in for the full days
    if (summaryReady) return; // the short rows are enough for this page; the full days load only if another page asks
    let alive = true;
    void ensureRange(NO_SPAN).then(() => {
      if (alive) setAllDone(true);
    });
    return () => {
      alive = false;
    };
  }, [ownData, firstDone, allDone, summaryPage, summaryKnown, summaryReady, ensureRange]);

  if (ownData) return <>{children}</>;
  if (!firstDone) return <PageSkeleton load={load} />;
  if (summaryReady || allDone) return <>{children}</>;
  return <PageSkeleton load={load} />;
}
