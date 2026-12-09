"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "@/components/data-provider";
import { grnDayKey, type GrnDays } from "@/lib/day-summary";
import { readGrnDayCounts } from "@/lib/grn-check-db";
import { isoOf } from "@/lib/grn-check";

// How many GRNs were uploaded for each outlet and day, for the Count & GRN table. A GRN is a delivery record, so this is shown ("DONE") and never
// counted as a missing check. The answer comes from the grn_check table, which holds every saved day, and the days already loaded add to it, so
// a day that was just uploaded shows at once. Without the table only the loaded days are known, and a day not known shows no GRN (not an error).
export function useGrnDays(): GrnDays {
  const { store, cloud } = useData();
  const [table, setTable] = useState<Map<string, number> | null>(null);
  const [saves, setSaves] = useState(0);
  const last = useRef(cloud);
  useEffect(() => {
    if (last.current !== "saved" && cloud === "saved") setSaves((n) => n + 1);
    last.current = cloud;
  }, [cloud]);

  useEffect(() => {
    let live = true;
    readGrnDayCounts()
      .then((m) => live && setTable(m))
      .catch((e) => console.error("grn days", e)); // the column only shows "no delivery" for days not known, so no message
    return () => {
      live = false;
    };
  }, [saves]);

  return useMemo(() => {
    const m = new Map(table ?? []);
    for (const d of Object.values(store)) {
      const n = d.grns?.length ?? 0;
      const iso = isoOf(d.date);
      if (!n || !iso) continue;
      const k = grnDayKey(d.ok, iso);
      m.set(k, Math.max(m.get(k) ?? 0, n));
    }
    return m;
  }, [table, store]);
}
