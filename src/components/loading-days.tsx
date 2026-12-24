"use client";

import { SegmentRing } from "@/components/segment-ring";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useData } from "@/components/data-provider";
import { NO_SPAN } from "@/lib/date-span";
import { isOwnDataPage, isRangePage, isSlimPage } from "@/lib/tiers";

// The app opens with only the latest week and each outlet's latest day. The Sales pages compare periods and draw the whole year, so they
// need every saved day. This asks for them when the page opens and says so while they load, because the figures and the Change
// percentages fill in when it finishes. A day already loaded is not fetched again.
// The pages that draw only sales (see lib/tiers.ts) already have every day as a short copy from the data gate, so they do not ask for the full days.
// This is the one loading card of the app: a small solid card in the bottom right corner with the ring and two lines. The page stays usable behind it.
// `value` is 0 to 1, or null when how far it is is not known (the blocks then chase around the ring).
function LoadingCard({ value, title, line }: { value: number | null; title: string; line: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="pointer-events-none fixed bottom-4 right-4 z-50 max-w-[calc(100vw-2rem)]">
      <div className="flex items-center gap-3 rounded-xl border bg-card py-3 pl-3.5 pr-5 shadow-lg">
        <SegmentRing value={value} size={52} />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          <p className="text-xs text-muted-foreground tabular-nums">{line}</p>
        </div>
      </div>
    </div>
  );
}

// True only once `on` has been true for `ms`. A load that ends sooner never shows the card, so days that are already in memory or come back
// quickly do not flash it.
function useAfter(on: boolean, ms = 300) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) {
      setLate(false);
      return;
    }
    const t = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on && late;
}

// How many is not known for a date change (it depends on the dates), so the ring chases and the line counts the days loaded so far.
function DatesCard() {
  const { store } = useData();
  const loaded = Object.keys(store).length;
  return <LoadingCard value={null} title="Loading the days for these dates" line={`${loaded.toLocaleString("en")} days loaded so far`} />;
}

// For the pages that read the days of the dates picked (they do not ask for every day): shown while those days load after the dates change.
export function LoadingDates({ busy }: { busy: boolean }) {
  const show = useAfter(busy);
  return show ? <DatesCard /> : null;
}

export function LoadingDays({ busy = false }: { busy?: boolean }) {
  const { ensureRange, ranging, load } = useData();
  const pathname = usePathname();
  // The short-copy pages, the pages that read the days of their own dates and the pages that use no day do not ask for every full day.
  const skip = isSlimPage(pathname) || isRangePage(pathname) || isOwnDataPage(pathname);
  useEffect(() => {
    if (!skip) void ensureRange(NO_SPAN);
  }, [ensureRange, skip]);
  const loadingAll = ranging && load.stage === "done";
  const show = useAfter(loadingAll || busy);
  if (!show) return null;
  if (!loadingAll) return <DatesCard />;
  const known = load.total > 0;
  // Every day is read but the page is still working the figures out: the ring chases and says so, instead of a count that never seems to finish.
  const finishing = known && load.done >= load.total;
  return finishing ? (
    <LoadingCard value={null} title="Working out the figures" line="All days are in" />
  ) : (
    <LoadingCard
      value={known ? load.done / load.total : null}
      title="Loading days"
      line={known ? `${load.done.toLocaleString("en")} of ${load.total.toLocaleString("en")} days` : "Getting the list of days"}
    />
  );
}
