"use client";

import { useEffect, useState } from "react";
import type { DateSpan } from "@/lib/date-span";

/**
 * For a page that reads only the days of the dates the person picks (see RANGE_PAGES in lib/tiers.ts). `want` is the dates picked; `load` reads the days
 * they need and resolves when those days are in the store. `span` is the dates the page draws: it changes to `want` only after `load` has finished, so the
 * page is never drawn from half the days. `ready` is false until the first load is done (the page shows its skeleton), `busy` is true while a later one runs.
 * Keep `load` stable (useCallback), because a new one starts the load again.
 */
export function useAppliedSpan(want: DateSpan, load: (want: DateSpan) => Promise<void>) {
  const [applied, setApplied] = useState<DateSpan>(want);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    void load(want).then(() => {
      if (alive) {
        setApplied(want);
        setReady(true);
      }
    });
    return () => {
      alive = false;
    };
  }, [want, load]);
  return { span: applied, ready, busy: ready && (applied.from !== want.from || applied.to !== want.to) };
}
