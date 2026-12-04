import { LoadRing } from "@/components/load-ring";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { LoadState } from "@/components/data-provider";

// What a page looks like while its data is still being fetched: the shape of the page in grey blocks, with a ring that shows how far
// the loading really is. The page itself replaces this once every day it needs has arrived, so no half-filled figures are ever shown.
export function PageSkeleton({ load }: { load: LoadState }) {
  const known = load.stage === "days" && load.total > 0;
  const value = known ? load.done / load.total : null;
  const message =
    load.stage === "index" ? "Reading the list of saved outlet days" : known ? `${load.done.toLocaleString("en")} of ${load.total.toLocaleString("en")} outlet days` : "Getting your data ready";
  return (
    <>
      <div aria-hidden className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-9 w-72 max-w-full" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>

        <Card className="flex-row flex-wrap gap-2 p-4 shadow-sm">
          <Skeleton className="h-9 w-56" />
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-9 w-32" />
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="gap-3 p-5 shadow-sm">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-8 w-32" />
              <Skeleton className="h-3 w-40" />
            </Card>
          ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="gap-4 p-5 shadow-sm lg:col-span-7">
            <Skeleton className="h-5 w-48" />
            <div className="flex h-56 items-end gap-2">
              {[40, 65, 50, 80, 60, 90, 55, 70, 45, 85, 62, 75].map((h, i) => (
                <Skeleton key={i} className="flex-1 rounded-b-none" style={{ height: `${h}%` }} />
              ))}
            </div>
          </Card>
          <Card className="gap-4 p-5 shadow-sm lg:col-span-5">
            <Skeleton className="h-5 w-40" />
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 flex-1" />
              </div>
            ))}
          </Card>
        </div>

        <Card className="gap-3 p-5 shadow-sm">
          <Skeleton className="h-5 w-44" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </Card>
      </div>

      {/* The page behind is dimmed so the eye goes to the ring in the middle of the screen. */}
      <div role="status" aria-live="polite" aria-busy="true" className="fixed inset-0 z-50 grid place-items-center bg-foreground/45 p-4">
        <div className="flex w-full max-w-xs flex-col items-center gap-4 rounded-2xl border bg-card px-8 py-7 text-center shadow-lg">
          <LoadRing value={value} size={104} />
          <div>
            <p className="text-base font-semibold">Loading your data</p>
            <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">{message}</p>
          </div>
        </div>
      </div>
    </>
  );
}
