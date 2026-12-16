"use client";

import { LoadRing } from "@/components/load-ring";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useData } from "@/components/data-provider";
import { NO_SPAN } from "@/lib/date-span";
import { isOwnDataPage, isRangePage, isSlimPage } from "@/lib/tiers";

// The app opens with only the latest week and each outlet's latest day. The Sales pages compare periods and draw the whole year, so they
// need every saved day. This asks for them when the page opens and says so while they load, because the figures and the Change
// percentages fill in when it finishes. A day already loaded is not fetched again.
// The pages that draw only sales (see lib/tiers.ts) already have every day as a short copy from the data gate, so they do not ask for the full days.
export function LoadingDays() {
  const { ensureRange, ranging, load } = useData();
  const pathname = usePathname();
  // The short-copy pages, the pages that read the days of their own dates and the pages that use no day do not ask for every full day.
  const skip = isSlimPage(pathname) || isRangePage(pathname) || isOwnDataPage(pathname);
  useEffect(() => {
    if (!skip) void ensureRange(NO_SPAN);
  }, [ensureRange, skip]);
  if (!ranging || load.stage !== "done") return null;
  return (
    <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
      <LoadRing value={load.total ? load.done / load.total : null} size={20} />
      Loading days… {load.done.toLocaleString()} of {load.total.toLocaleString()}
    </p>
  );
}
