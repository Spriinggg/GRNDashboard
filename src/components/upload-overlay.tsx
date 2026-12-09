"use client";

import { RobotProgressCard } from "@/components/robot-progress";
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
      {/* The robot colours in from the feet up as the upload progresses. */}
      <RobotProgressCard frac={frac} title={title} line={line} detail={reading && progress.name ? progress.name : undefined} note="Please keep this page open." />
    </div>
  );
}
