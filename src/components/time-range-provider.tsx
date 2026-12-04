"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { FULL_DAY, makeRange } from "@/lib/time-range";
import type { TimeRange } from "@/lib/time-range";

// The time of day the person chose, shared by every date filter, so the same hours stay chosen as they move between pages.
// It is kept for this browser tab only. A page uses it only where it has figures for each hour.
const KEY = "grn.timeRange";
type Ctx = { range: TimeRange; setRange: (r: TimeRange) => void };
const TimeCtx = createContext<Ctx>({ range: FULL_DAY, setRange: () => {} });
export const useTimeRange = () => useContext(TimeCtx);

function saved(): TimeRange {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return FULL_DAY;
    const p = JSON.parse(raw) as Partial<TimeRange>;
    return typeof p.from === "number" && typeof p.to === "number" ? makeRange(p.from, p.to) : FULL_DAY;
  } catch {
    return FULL_DAY;
  }
}

export function TimeRangeProvider({ children }: { children: React.ReactNode }) {
  const [range, set] = useState<TimeRange>(FULL_DAY);
  // Read after the first render, so the page the server drew and the first page in the browser are the same.
  useEffect(() => {
    set(saved());
  }, []);
  const setRange = useCallback((r: TimeRange) => {
    set(r);
    try {
      sessionStorage.setItem(KEY, JSON.stringify(r));
    } catch {
      /* the choice is kept for this page view only */
    }
  }, []);
  const value = useMemo(() => ({ range, setRange }), [range, setRange]);
  return <TimeCtx.Provider value={value}>{children}</TimeCtx.Provider>;
}
