"use client";

import { useEffect, useState } from "react";
import { useData } from "@/components/data-provider";
import { PageSkeleton } from "@/components/page-skeleton";
import { NO_SPAN } from "@/lib/date-span";

// Shows the skeleton, dimmed, with the loading ring in the middle until every saved day has arrived, so no page is ever drawn half
// filled and then jumps (303 outlet days, then 12,995). It stays out of the way afterwards: a later fetch does not bring it back.
export function DataGate({ children }: { children: React.ReactNode }) {
  const { load, ensureRange } = useData();
  const [allDone, setAllDone] = useState(false);
  const firstDone = load.stage === "done";

  useEffect(() => {
    if (!firstDone || allDone) return;
    let alive = true;
    void ensureRange(NO_SPAN).then(() => {
      if (alive) setAllDone(true);
    });
    return () => {
      alive = false;
    };
  }, [firstDone, allDone, ensureRange]);

  if (!firstDone || !allDone) return <PageSkeleton load={load} />;
  return <>{children}</>;
}
