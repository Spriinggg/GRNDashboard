"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useData } from "@/components/data-provider";
import { dm, formatRm } from "@/components/chart-kit";
import { OutletCharts } from "@/components/outlet-charts";
import { DateRangeFilter, type DatePreset } from "@/components/date-range-filter";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fromIso, spanText, type DateSpan, type Dow } from "@/lib/date-span";
import { outletPerf } from "@/lib/outlet-perf";
import { outletRows } from "@/lib/outlets";
import { addDaysIso, todayIso } from "@/lib/today";
import { cn } from "@/lib/utils";

type Tone = "good" | "warn" | "bad" | "none";
const DOT: Record<Tone, string> = { good: "bg-success", warn: "bg-warning", bad: "bg-danger", none: "bg-muted-foreground/40" };
const WORD: Record<Tone, string> = { good: "Good", warn: "Check", bad: "Problem", none: "No data" };

// One big figure with a coloured dot and a plain word, so a glance says whether it is fine.
function Tile({ title, figure, line, tone }: { title: string; figure: string; line: string; tone: Tone }) {
  return (
    <Card className="gap-1 p-4 shadow-sm">
      <p className="flex items-center justify-between text-sm font-medium text-muted-foreground">
        {title}
        <span className="inline-flex items-center gap-1.5 text-xs">
          <i aria-hidden className={cn("size-2.5 rounded-full", DOT[tone])} />
          {WORD[tone]}
        </span>
      </p>
      <p className="text-3xl font-bold tabular-nums">{figure}</p>
      <p className="text-xs text-muted-foreground">{line}</p>
    </Card>
  );
}

function Performance() {
  const o = useSearchParams().get("o") ?? "";
  const { store, daysByOutlet, bounds, ensureRange } = useData();
  const latest = bounds?.max ?? todayIso();
  const [span, setSpan] = useState<DateSpan | null>(null);
  const [dow, setDow] = useState<Dow>("all");
  // First view: the 30 days that end on the newest saved day.
  const sp: DateSpan = span ?? { from: addDaysIso(latest, -29), to: latest };

  useEffect(() => {
    void ensureRange(sp);
  }, [ensureRange, sp.from, sp.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const row = useMemo(() => outletRows(store, daysByOutlet).find((r) => r.ok === o), [store, daysByOutlet, o]);
  const p = useMemo(() => outletPerf(store, o, sp, dow), [store, o, sp.from, sp.to, dow]); // eslint-disable-line react-hooks/exhaustive-deps

  const presets: DatePreset[] = [
    { key: "d7", label: "Last 7 days", span: { from: addDaysIso(latest, -6), to: latest } },
    { key: "d30", label: "Last 30 days", span: { from: addDaysIso(latest, -29), to: latest } },
    { key: "m", label: "This month", span: { from: `${latest.slice(0, 7)}-01`, to: latest } },
  ];

  if (!row) {
    return (
      <>
        <PageHeader title="Outlet performance" subtitle="Pick an outlet on the Outlets page." />
        <Button nativeButton={false} render={<Link href="/outlets" />}>Back to Outlets</Button>
      </>
    );
  }

  const n = p.days.length;
  const counted = p.days.filter((d) => d.counted).length;
  const fcOver = p.fcActual !== null && p.fcIdeal !== null ? p.fcActual - p.fcIdeal : null;
  const grnPct = p.grnTotal ? ((p.grnTotal - p.grnMissing) / p.grnTotal) * 100 : null;
  const compPct = n ? (p.complete / n) * 100 : null;

  const tiles = [
    {
      title: "Food cost",
      figure: p.fcActual !== null ? `${p.fcActual.toFixed(1)}%` : "n/a",
      line: fcOver !== null ? `${fcOver >= 0 ? fcOver.toFixed(1) : "0.0"} points above the ideal ${p.fcIdeal!.toFixed(1)}%` : "Needs sales and stock movement",
      tone: (fcOver === null ? "none" : fcOver > 3 ? "bad" : fcOver > 1.5 ? "warn" : "good") as Tone,
    },
    {
      title: "Stock short",
      figure: counted ? formatRm(p.short) : "n/a",
      line: counted ? `${p.critItems} critical ${p.critItems === 1 ? "item" : "items"} · over ${counted} counted ${counted === 1 ? "day" : "days"}` : "No stock count in these dates",
      tone: (!counted ? "none" : p.critItems > 5 ? "bad" : p.critItems > 0 ? "warn" : "good") as Tone,
    },
    {
      title: "GRN matched",
      figure: grnPct !== null ? `${Math.round(grnPct)}%` : "n/a",
      line: grnPct !== null ? `${p.grnMissing} of ${p.grnTotal} items not in stock movement` : "No GRN matched against a stock movement in these dates",
      tone: (grnPct === null ? "none" : grnPct < 80 ? "bad" : grnPct < 95 ? "warn" : "good") as Tone,
    },
    {
      title: "Data complete",
      figure: compPct !== null ? `${Math.round(compPct)}%` : "n/a",
      line: n ? `${p.complete} of ${n} days have a count, GRN and POS deductions` : "No days loaded",
      tone: (compPct === null ? "none" : compPct < 50 ? "bad" : compPct < 80 ? "warn" : "good") as Tone,
    },
  ];

  // Every day of the period, so a day with nothing loaded shows as missing. It stops at the newest saved day.
  const calEnd = (sp.to && sp.to < latest ? sp.to : latest);
  const calStart = sp.from || p.days[0]?.iso || calEnd;
  const calDays: string[] = [];
  for (let d = calStart > addDaysIso(calEnd, -92) ? calStart : addDaysIso(calEnd, -92); d <= calEnd && calDays.length < 100; d = addDaysIso(d, 1)) calDays.push(d); // every day, so the weeks line up
  const calLead = calDays.length ? (fromIso(calDays[0]).getDay() + 6) % 7 : 0;
  const byIso = new Map(p.days.map((d) => [d.iso, d]));
  const coverage = (
    [
      ["Stock count", (d: (typeof p.days)[number]) => d.counted],
      ["GRN", (d: (typeof p.days)[number]) => d.hasGrn],
      ["Movement", (d: (typeof p.days)[number]) => d.hasMove],
      ["Sales", (d: (typeof p.days)[number]) => d.hasSales],
    ] as const
  ).map(([name, f]) => {
    const ok = (iso: string) => {
      const d = byIso.get(iso);
      return !!d && f(d);
    };
    const have = calDays.filter(ok).length;
    return { name, ok, have, pct: calDays.length ? Math.round((have / calDays.length) * 100) : 0 };
  });

  return (
    <>
      <PageHeader title={row.name} subtitle={`${row.area} · ${spanText(sp)} · ${n} ${n === 1 ? "day" : "days"} loaded`} />

      <Card className="gap-0 p-0 shadow-sm">
        <div className="flex flex-wrap items-center gap-2 p-4">
          <Button variant="outline" nativeButton={false} render={<Link href="/outlets" />} className="h-9 gap-1.5">
            <ArrowLeft className="size-4" aria-hidden /> Outlets
          </Button>
          <DateRangeFilter label="Days" value={sp} onChange={setSpan} min={bounds ? fromIso(bounds.min) : new Date(2026, 0, 1)} max={fromIso(todayIso())} dow={dow} onDowChange={setDow} presets={presets} />
        </div>
      </Card>

      <section aria-label="At a glance" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => (
          <Tile key={t.title} {...t} />
        ))}
      </section>

      <OutletCharts perf={p} />

      <section aria-label="Data completeness" className="grid gap-4">
        <Card className="gap-3 p-4 shadow-sm">
          <div>
            <h2 className="text-base font-semibold">Is the data complete?</h2>
            <p className="text-xs text-muted-foreground">One calendar for each kind of file, a week on each row. Green means the file is loaded for that day, grey means it is missing. The bar shows how much of the period is covered.</p>
          </div>
          {calDays.length ? (
            <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
              {coverage.map((c) => (
                <div key={c.name}>
                  <div className="mb-1 flex items-baseline justify-between text-sm">
                    <span className="font-medium">{c.name}</span>
                    <span className="font-semibold tabular-nums">{c.pct}%</span>
                  </div>
                  <div className="mb-3 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${c.name}: ${c.have} of ${calDays.length} days`}>
                    <div className={cn("h-full rounded-full", c.pct >= 80 ? "bg-success" : c.pct >= 50 ? "bg-warning" : "bg-danger")} style={{ width: `${c.pct}%` }} />
                  </div>
                  <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-muted-foreground">
                    {["M", "T", "W", "T", "F", "S", "S"].map((w, i) => (
                      <span key={i}>{w}</span>
                    ))}
                    {Array.from({ length: calLead }).map((_, i) => (
                      <span key={`b${i}`} />
                    ))}
                    {calDays.map((iso) => {
                      const ok = c.ok(iso);
                      return (
                        <span key={iso} title={`${dm(iso)}: ${ok ? "loaded" : "missing"}`} className={cn("flex aspect-square items-center justify-center rounded text-[10px] tabular-nums", ok ? "bg-success text-white" : "bg-muted text-muted-foreground")}>
                          {+iso.slice(8, 10)}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No data for these dates.</p>
          )}
        </Card>
      </section>
    </>
  );
}

export default function OutletPerformancePage() {
  return (
    <Suspense fallback={null}>
      <Performance />
    </Suspense>
  );
}
