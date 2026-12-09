"use client";

import { DancingRobot } from "@/components/dancing-robot";

// The card with the dancing robot that colours in from the feet up, the percentage, what is being done and a line of detail. The Upload overlay
// and the GRN cross-check use it, so a long job looks the same wherever it is. `frac` is 0 to 1, or null when how far it is is not known yet
// (the robot then dances in one colour and there is no percentage).
export function RobotProgressCard({ frac, title, line, detail, note }: { frac: number | null; title: string; line?: string; detail?: string; note?: string }) {
  return (
    <div className="flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl border bg-card px-8 py-7 text-center shadow-lg">
      <DancingRobot size={116} progress={frac} className="text-primary" />
      {frac != null ? <p className="-mt-1 text-lg font-bold tabular-nums">{Math.round(frac * 100)}%</p> : null}
      <div className="min-w-0">
        <p className="text-base font-semibold">{title}</p>
        {line ? <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">{line}</p> : null}
        {detail ? <p className="mt-1 break-all text-xs text-muted-foreground">{detail}</p> : null}
      </div>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}
