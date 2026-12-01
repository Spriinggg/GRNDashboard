"use client";

import { Loader2 } from "lucide-react";
import { useEffect } from "react";
import { useData } from "@/components/data-provider";
import { NO_SPAN } from "@/lib/date-span";

// The app opens with only the latest week and each outlet's latest day. The Sales pages compare periods and draw the whole year, so they
// need every saved day. This asks for them when the page opens and says so while they load, because the figures and the Change
// percentages fill in when it finishes. A day already loaded is not fetched again.
export function LoadingDays() {
  const { ensureRange, ranging } = useData();
  useEffect(() => {
    void ensureRange(NO_SPAN);
  }, [ensureRange]);
  if (!ranging) return null;
  return (
    <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
      Loading earlier days from Supabase. The figures and the Change percentages fill in when it finishes.
    </p>
  );
}
