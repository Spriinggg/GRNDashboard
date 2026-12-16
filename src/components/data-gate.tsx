"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useData } from "@/components/data-provider";
import { PageSkeleton } from "@/components/page-skeleton";
import { NO_SPAN } from "@/lib/date-span";
import { isOwnDataPage, isRangePage, isSlimPage } from "@/lib/tiers";

// Pages that can be drawn from the short day summary (day_summary) instead of every full day.
const SUMMARY_PAGES = ["/discipline"];

// Shows the skeleton, dimmed, with the loading ring in the middle until every saved day has arrived, so no page is ever drawn half
// filled and then jumps (303 outlet days, then 12,995). It stays out of the way afterwards: a later fetch does not bring it back.
// The one exception is a page in SUMMARY_PAGES while the summary is complete: it needs only the short rows, so it opens as soon as they are
// read. If the summary table is missing, out of date or fails, the gate waits for every full day exactly as before.
// The pages that draw only sales (SLIM_PAGES, see lib/tiers.ts) wait for the short copy of every day (day_slim, about 18 MB) instead of the full days
// (337 MB). If the short copy cannot be read, they wait for the full days as before.
export function DataGate({ children }: { children: React.ReactNode }) {
  const { load, ensureRange, ensureSummary, ensureSlim, daySummary } = useData();
  const pathname = usePathname();
  const [allDone, setAllDone] = useState(false);
  const [slim, setSlim] = useState<"idle" | "ready" | "failed">("idle");
  const firstDone = load.stage === "done";
  const summaryPage = SUMMARY_PAGES.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const ownData = isOwnDataPage(pathname); // see OWN_DATA_PAGES in lib/tiers.ts
  const slimPage = isSlimPage(pathname);
  const rangePage = isRangePage(pathname);
  const summaryKnown = daySummary.status !== "idle" && daySummary.status !== "loading";
  const summaryReady = summaryPage && daySummary.status === "ready";
  const slimReady = slimPage && slim === "ready";

  useEffect(() => {
    if (firstDone && summaryPage) void ensureSummary();
  }, [firstDone, summaryPage, ensureSummary]);

  useEffect(() => {
    if (!slimPage || !firstDone || slim !== "idle") return;
    let alive = true;
    void ensureSlim().then((ok) => {
      if (alive) setSlim(ok ? "ready" : "failed");
    });
    return () => {
      alive = false;
    };
  }, [slimPage, firstDone, slim, ensureSlim]);

  useEffect(() => {
    if (ownData || rangePage || !firstDone || allDone) return; // a range page reads the days of its own dates (see lib/tiers.ts)
    if (slimPage && slim !== "failed") return; // the short copy is being read (or is ready): the full days load only if another page asks
    if (summaryPage && !summaryKnown) return; // wait until it is known whether the summary can stand in for the full days
    if (summaryReady) return; // the short rows are enough for this page; the full days load only if another page asks
    let alive = true;
    void ensureRange(NO_SPAN).then(() => {
      if (alive) setAllDone(true);
    });
    return () => {
      alive = false;
    };
  }, [ownData, rangePage, firstDone, allDone, slimPage, slim, summaryPage, summaryKnown, summaryReady, ensureRange]);

  if (ownData) return <>{children}</>;
  if (!firstDone) return <PageSkeleton load={load} />;
  if (rangePage || summaryReady || slimReady || allDone) return <>{children}</>;
  return <PageSkeleton load={load} />;
}
