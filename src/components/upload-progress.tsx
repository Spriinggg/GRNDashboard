"use client";

import { RobotProgressCard } from "@/components/robot-progress";

// The overlay of a running upload: the page behind goes dim, so nothing else is started, and the dancing robot colours in from the feet up with the
// percentage, what is being done and the file at hand. Every file parser shows its progress with this one (the Upload overlay of the provider and
// the POS items card), so a long upload looks the same whichever file type it is. `frac` is 0 to 1, or null while how far it is is not known.
export function UploadProgressView({ stage, line, frac, detail }: { stage: "reading" | "saving"; line?: string; frac: number | null; detail?: string }) {
  const title = stage === "reading" ? "Reading files" : "Saving to Supabase";
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="fixed inset-0 z-50 grid place-items-center bg-foreground/45 p-4">
      {/* The robot colours in from the feet up as the upload progresses. */}
      <RobotProgressCard frac={frac} title={title} line={line} detail={detail} note="Please keep this page open." />
    </div>
  );
}
