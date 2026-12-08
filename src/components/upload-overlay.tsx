"use client";

import { DancingRobot } from "@/components/dancing-robot";
import { useData } from "@/components/data-provider";
import { uploadFraction } from "@/lib/upload-report";

// While files are being read and saved: the page behind goes dim, so nothing else is started, and a ring in the middle shows how far
// the upload is. First it follows the files read, then the outlet days saved to Supabase.
export function UploadOverlay() {
  const { progress } = useData();
  if (!progress) return null;
  const reading = progress.stage === "reading";
  const title = reading ? "Reading files" : "Saving to Supabase";
  const line = reading ? `File ${Math.min(progress.done + 1, progress.total)} of ${progress.total}` : progress.total ? `${progress.done.toLocaleString("en")} of ${progress.total.toLocaleString("en")} outlet days` : "Almost done";
  const frac = uploadFraction({ stage: progress.stage, done: progress.done, total: progress.total });
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="fixed inset-0 z-50 grid place-items-center bg-foreground/45 p-4">
      <div className="flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl border bg-card px-8 py-7 text-center shadow-lg">
        {/* The robot colours in from the feet up as the upload progresses. */}
        <DancingRobot size={116} progress={frac} className="text-primary" />
        {frac != null ? <p className="-mt-1 text-lg font-bold tabular-nums">{Math.round(frac * 100)}%</p> : null}
        <div className="min-w-0">
          <p className="text-base font-semibold">{title}</p>
          <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">{line}</p>
          {reading && progress.name ? <p className="mt-1 break-all text-xs text-muted-foreground">{progress.name}</p> : null}
        </div>
        <p className="text-xs text-muted-foreground">Please keep this page open.</p>
      </div>
    </div>
  );
}
