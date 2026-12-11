"use client";

import { ArrowLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ItemTimeline } from "@/components/item-timeline";
import { Button } from "@/components/ui/button";
import type { DayBar, FlaggedLine } from "@/lib/anomaly";
import { Legend, X_H, X_H_ONLY, axis, box, compact, dm, formatRm as rm, signed, xTitle, yTitle } from "@/components/chart-kit";
import { formatDate } from "@/lib/date-span";
import { cn } from "@/lib/utils";

// The flagged counts of the Food variance page, read at three levels: every day (how big, and which days), one day (which
// counts), one item (what the system held and what was counted over the days around it, so a typing mistake shows as a spike).
// Click a day with a hatched bar to open it, click a count to see its item, and use Back or the path above the chart to go up again.
export function AnomalyExplorer({ bars, lines, periodLabel }: { bars: DayBar[]; lines: FlaggedLine[]; periodLabel: string }) {
  const [day, setDay] = useState<string | null>(null);
  const [pick, setPick] = useState<FlaggedLine | null>(null);

  const dayLines = useMemo(() => (day ? lines.filter((l) => l.iso === day).sort((a, b) => Math.abs(b.rm) - Math.abs(a.rm)) : []), [day, lines]);
  const heading = pick ? `${pick.item}, ${pick.outlet}` : day ? `Flagged counts on ${formatDate(day)}` : "Flagged counts, day by day";
  const sub = pick
    ? "What the system held and what was counted, on the days this item was counted around it."
    : day
      ? "The size of each flagged count that day. Click one to see its item over time."
      : `Short each day for ${periodLabel}. Flagged counts are hatched. Click a day with a hatched bar to see them.`;

  const goDay = () => setPick(null);
  const goAll = () => {
    setPick(null);
    setDay(null);
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2">
        {day || pick ? (
          <nav aria-label="Path" className="flex flex-wrap items-center gap-1.5 text-sm">
            <Button variant="outline" size="sm" onClick={pick ? goDay : goAll} aria-label="Back">
              <ArrowLeft aria-hidden /> Back
            </Button>
            <ol className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
              <li>
                <button type="button" onClick={goAll} className="rounded hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                  All days
                </button>
              </li>
              {day ? (
                <>
                  <li aria-hidden>
                    <ChevronRight className="size-3.5" />
                  </li>
                  <li>
                    {pick ? (
                      <button type="button" onClick={goDay} className="rounded hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                        {dm(day)}
                      </button>
                    ) : (
                      <span aria-current="page" className="font-semibold text-foreground">
                        {dm(day)}
                      </span>
                    )}
                  </li>
                </>
              ) : null}
              {pick ? (
                <>
                  <li aria-hidden>
                    <ChevronRight className="size-3.5" />
                  </li>
                  <li aria-current="page" className="font-semibold text-foreground">
                    {pick.item}
                  </li>
                </>
              ) : null}
            </ol>
          </nav>
        ) : null}
        <div>
          <h2 className="text-base font-semibold">{heading}</h2>
          <p className="text-sm text-muted-foreground">{sub}</p>
        </div>
      </div>

      {!day ? (
        <>
          <div role="img" aria-label={`Short each day, with the flagged counts drawn hatched on top. ${bars.filter((b) => b.lines).length} days have counts left out.`} className="h-[310px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
                <defs>
                  <pattern id="anomaly-hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
                    <rect width="6" height="6" fill="var(--primary)" fillOpacity={0.16} />
                    <line x1="0" y1="0" x2="0" y2="6" stroke="var(--primary)" strokeWidth={2.5} />
                  </pattern>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="iso" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} tickFormatter={dm} interval={bars.length > 12 ? Math.ceil(bars.length / 8) - 1 : 0} height={X_H} label={xTitle("Day")} />
                <YAxis tick={axis} tickLine={false} axisLine={false} width={64} label={yTitle("Short (RM)")} tickFormatter={(v) => compact(Number(v))} />
                <Tooltip
                  cursor={{ fill: "var(--muted)" }}
                  content={(p) => {
                    const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: DayBar }[] };
                    const b = active && payload?.[0]?.payload;
                    if (!b) return null;
                    return (
                      <div style={box} className="min-w-52 px-3 py-2.5 shadow-sm">
                        <p className="mb-1 font-semibold">{formatDate(b.iso)}</p>
                        <p className="flex justify-between gap-6 tabular-nums">
                          <span className="text-muted-foreground">Short, other counts</span>
                          <b className="font-semibold">{rm(b.normal)}</b>
                        </p>
                        <p className="flex justify-between gap-6 tabular-nums">
                          <span className="text-muted-foreground">Flagged</span>
                          <b className="font-semibold">{b.lines ? `${rm(b.flagged)} · ${b.lines} ${b.lines === 1 ? "count" : "counts"}` : "none"}</b>
                        </p>
                        {b.lines ? <p className="mt-1.5 text-primary">Click to see the counts</p> : null}
                      </div>
                    );
                  }}
                />
                <Bar dataKey="normal" stackId="d" fill="var(--muted-foreground)" fillOpacity={0.4} stroke="var(--card)" strokeWidth={2} maxBarSize={26} isAnimationActive={false} />
                <Bar
                  dataKey="flagged"
                  stackId="d"
                  fill="url(#anomaly-hatch)"
                  stroke="var(--primary)"
                  strokeWidth={1.5}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={26}
                  cursor="pointer"
                  isAnimationActive={false}
                  onClick={(d: unknown) => {
                    const b = ((d as { payload?: DayBar }).payload ?? d) as DayBar;
                    if (b.lines) setDay(b.iso);
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Legend items={[{ kind: "short", label: "Short, other counts" }, { kind: "left", label: "Flagged as a likely mistake" }]} />
        </>
      ) : !pick ? (
        <>
          <div role="img" aria-label={`The ${dayLines.length} flagged counts on ${formatDate(day)}, largest first.`} style={{ height: dayLines.length * 40 + 16 + X_H_ONLY }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dayLines.map((l) => ({ ...l, size: Math.abs(l.rm) }))} layout="vertical" margin={{ top: 2, right: 84, bottom: 2, left: 0 }} barCategoryGap={10}>
                <CartesianGrid horizontal={false} stroke="var(--border)" />
                <XAxis type="number" tick={false} tickLine={false} axisLine={false} height={X_H_ONLY} label={xTitle("Flagged value (RM)")} domain={[0, "dataMax"]} />
                <YAxis type="category" dataKey="item" width={190} label={yTitle("Item")} tickLine={false} axisLine={false} interval={0} tick={{ ...axis, fill: "var(--foreground)" }} tickFormatter={(v: string) => (v.length > 26 ? v.slice(0, 25) + "…" : v)} />
                <Tooltip
                  cursor={{ fill: "var(--muted)" }}
                  content={(p) => {
                    const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: FlaggedLine }[] };
                    const l = active && payload?.[0]?.payload;
                    if (!l) return null;
                    return (
                      <div style={box} className="min-w-52 px-3 py-2.5 shadow-sm">
                        <p className="font-semibold">{l.item}</p>
                        <p className="mb-1 text-muted-foreground">{l.outlet}</p>
                        <p className="flex justify-between gap-6 tabular-nums">
                          <span className="text-muted-foreground">{l.rm < 0 ? "Short" : "Over"}</span>
                          <b className={cn("font-semibold", l.rm < 0 ? "text-danger" : "text-success")}>{signed(l.rm)}</b>
                        </p>
                        <p className="mt-1.5 text-primary">Click to see this item over time</p>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="size"
                  radius={4}
                  maxBarSize={24}
                  isAnimationActive={false}
                  cursor="pointer"
                  onClick={(d: unknown) => setPick(((d as { payload?: FlaggedLine }).payload ?? d) as FlaggedLine)}
                  label={{ position: "right", fontSize: 12, fontWeight: 600, fill: "var(--foreground)", formatter: (v: unknown) => rm(Number(v)) }}
                >
                  {dayLines.map((l) => (
                    <Cell key={`${l.ok}|${l.code}`} fill={l.rm < 0 ? "var(--danger)" : "var(--success)"} fillOpacity={0.9} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Legend items={[{ kind: "short", label: "Short (counted under the system)" }, { kind: "over", label: "Over (counted above the system)" }]} />
        </>
      ) : (
        <ItemTimeline pick={pick} />
      )}

    </div>
  );
}
