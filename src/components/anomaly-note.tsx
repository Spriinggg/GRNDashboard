"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { REASONS, reasonLabel } from "@/lib/anomaly-detect";
import type { Reason } from "@/lib/anomaly-detect";

const rm = (n: number) => `RM ${Math.round(Math.abs(n)).toLocaleString("en")}`;

// The left side of the anomaly card: how many counts look like data entry mistakes, what they add up to, and why each was flagged.
// They are flagged, never removed: they stay in the data and in every figure.
export function AnomalyNote({
  count,
  short,
  over,
  byReason,
  href,
}: {
  count: number;
  short: number;
  over: number;
  byReason: Record<Reason, number>;
  href: string;
}) {
  return (
    <div role="note" aria-labelledby="anomaly-title" className="flex h-full flex-col gap-5">
      <div>
        <h2 id="anomaly-title" className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
          <TriangleAlert aria-hidden className="size-4 text-warning" strokeWidth={2.25} />
          Likely data entry mistakes
        </h2>
        <p className="mt-2 text-4xl font-semibold tracking-tight tabular-nums">{count}</p>
        <p className="text-sm text-muted-foreground">{count === 1 ? "count is" : "counts are"} flagged, not removed</p>
      </div>

      <dl className="grid grid-cols-2 gap-4 border-y py-4 tabular-nums">
        <div>
          <dt className="text-xs text-muted-foreground">Short</dt>
          <dd className="text-lg font-semibold text-danger">{rm(short)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Over</dt>
          <dd className="text-lg font-semibold text-success">{rm(over)}</dd>
        </div>
      </dl>

      <ul className="flex flex-col gap-1.5 text-sm">
        {REASONS.filter((r) => byReason[r] > 0).map((r) => (
          <li key={r} className="flex justify-between gap-4">
            <span className="text-muted-foreground">{reasonLabel(r)}</span>
            <b className="font-semibold tabular-nums">{byReason[r]}</b>
          </li>
        ))}
      </ul>

      <div className="mt-auto">
        <Button nativeButton={false} size="sm" render={<Link href={href} />}>
          Open the anomaly dashboard
        </Button>
      </div>
    </div>
  );
}
