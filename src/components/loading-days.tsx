"use client";

import { LoadRing } from "@/components/load-ring";
import { useEffect } from "react";
import { useData } from "@/components/data-provider";
import { NO_SPAN } from "@/lib/date-span";

// The app opens with only the latest week and each outlet's latest day. The Sales pages compare periods and draw the whole year, so they
// need every saved day. This asks for them when the page opens and says so while they load, because the figures and the Change
// percentages fill in when it finishes. A day already loaded is not fetched again.
export function LoadingDays() {
  const { ensureRange, ranging, load } = useData();
  useEffect(() => {
    void ensureRange(NO_SPAN);
  }, [ensureRange]);
  if (!ranging || load.stage !== "done") return null;
  return (
    <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
      <LoadRing value={load.total ? load.done / load.total : null} size={20} />
      Loading days… {load.done.toLocaleString()} of {load.total.toLocaleString()}
    </p>
  );
}
