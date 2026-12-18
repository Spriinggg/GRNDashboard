import { ArrowRight, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/date-span";
import type { Impossible } from "@/lib/pnl-real";
import { cn } from "@/lib/utils";

const rm = (n: number) => `${n < 0 ? "−" : ""}RM ${Math.abs(Math.round(n)).toLocaleString("en-MY")}`;

function Figure({ label, value, note, bad }: { label: string; value: string; note: string; bad?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 bg-card px-4 py-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("font-display text-xl font-bold tabular-nums", bad && "text-danger")}>{value}</dd>
      <dd className="text-xs text-muted-foreground">{note}</dd>
    </div>
  );
}

/**
 * Shown on Profit & loss when the cost of food cannot be trusted: it is zero or negative, or the impossible days outweigh it.
 * It states the figure that is shown, how many days are impossible and the worst ones, and links to the Anomaly variance page on the same dates.
 */
export function FoodCostWarning({ cost, costPct, impossible, period, href }: { cost: number; costPct: number | null; impossible: Impossible; period: string; href: string }) {
  const { days, sum, outlets, worst } = impossible;
  return (
    <section role="status" aria-label="Cost of food warning" className="rounded-xl border border-warning/60 bg-warning-soft p-4 sm:p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-warning/30" aria-hidden>
            <TriangleAlert className="size-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-semibold">The cost of food is not reliable for {period}</h2>
            <p className="max-w-prose text-sm text-muted-foreground">
              Some stock counts hold impossible quantities, such as a figure typed without its decimal point. They pull the cost of food down, so the gross profit and margin below look better than they are.
            </p>
          </div>
        </div>
        <Button nativeButton={false} render={<Link href={href} />} className="shrink-0 self-start">
          Review these counts
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      </div>

      <dl className="mt-4 grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3">
        <Figure label="Cost of food shown" value={rm(cost)} note={costPct === null ? "of net sales" : `${costPct.toFixed(1)}% of net sales`} bad={cost <= 0} />
        <Figure label="Impossible days" value={days.toLocaleString("en-MY")} note={`in ${outlets} ${outlets === 1 ? "outlet" : "outlets"}, food used below −RM 1,000`} />
        <Figure label="What those days add up to" value={rm(sum)} note="should have been a cost, not a gain" bad />
      </dl>

      {worst.length ? (
        <div className="mt-4">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Worst days</h3>
          <ol className="mt-1.5 divide-y rounded-lg border bg-card text-sm">
            {worst.map((w) => (
              <li key={w.outlet + w.iso} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-2">
                <span className="min-w-0 font-medium">
                  {w.outlet} <span className="font-normal text-muted-foreground">· {formatDate(w.iso)}</span>
                </span>
                <span className="tabular-nums">
                  <span className="font-medium text-danger">{rm(w.actual)}</span>
                  <span className="text-muted-foreground"> on sales of {rm(w.sales)}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
