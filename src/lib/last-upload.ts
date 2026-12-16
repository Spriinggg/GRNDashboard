"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

/** The most recent upload over the days of these outlets: when and by whom. */
export type LastUpload = { upAt: string; upBy: string | null };

/**
 * The latest upload over every saved day of the given outlet keys (null means every outlet), read from the short copy of the days (day_slim) so the Dashboard
 * does not need every full day just to name the last upload. `undefined` while it is being read, `null` when nothing has been uploaded.
 */
export function useLastUpload(outletKeys: string[] | null): LastUpload | null | undefined {
  const [state, setState] = useState<{ key: string; value: LastUpload | null } | null>(null);
  const key = outletKeys === null ? "*" : outletKeys.join(",");
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    let q = supabase.from("day_slim").select("upAt:data->>upAt,upBy:data->>upBy").not("data->>upAt", "is", null);
    if (outletKeys !== null) q = q.in("outlet_key", outletKeys);
    q.order("data->>upAt", { ascending: false })
      .limit(1)
      .then(({ data, error }) => {
        if (!live) return;
        if (error) console.error("last upload", error);
        const row = (data as { upAt: string; upBy: string | null }[] | null)?.[0];
        setState({ key, value: error || !row ? null : { upAt: row.upAt, upBy: row.upBy } });
      });
    return () => {
      live = false;
    };
    // outletKeys is read through `key`, which changes whenever the list does
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state && state.key === key ? state.value : undefined;
}
