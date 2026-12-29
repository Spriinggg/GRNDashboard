"use client";

import { useState } from "react";
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { X_H_ONLY, axis, box, compact, formatRm as rm, xTitle } from "@/components/chart-kit";
import { CauseHeatmap } from "@/components/cause-heatmap";
import { Seg } from "@/components/sales-ui";
import { CASE_CAUSES, CAUSE_LABEL } from "@/lib/anomaly-cases";
import type { CaseCause, CauseRow, GridRow } from "@/lib/anomaly-cases";
import { cn } from "@/lib/utils";

type Measure = "count" | "value";
const ROW = 44;

// What people found when they followed up the flagged counts, the most common cause first. The leader is red and the rest grey, so the answer is
// seen before the axis is read. A click narrows the page to that cause.
export function AnomalyCauses({ rows, flagged, known, selected, onPick, grid, selectedOutlet, onPickCell }: { rows: CauseRow[]; /** Counts to follow up for the filters of the page, and how many of them have a cause. */ flagged: number; known: number; selected: CaseCause | null; onPick: (c: CaseCause) => void; grid: GridRow[]; selectedOutlet: string | null; onPickCell: (ok: string, cause: CaseCause) => void }) {
  const [measure, setMeasure] = useState<Measure>("count");
  const data = [...rows].sort((a, b) => b[measure] - a[measure] || b.value - a.value).map((r) => ({ ...r, name: CAUSE_LABEL[r.cause] }));
  const total = data.reduce((s, r) => s + r[measure], 0);
  const share = (r: CauseRow) => Math.round((r[measure] / total) * 100);
  const top = data[0];
  const first = data.filter((r) => r[measure] === top?.[measure]); // more than one when they are level
  const tied = first.length > 1;
  // Two or three level causes are worth naming in red; when most are level, nothing stands out.
  const leads = (r: CauseRow) => first.length <= 3 && r[measure] === top?.[measure];

  const causes = CASE_CAUSES.filter((c) => grid.some((r) => r.cells[c]));

  return (
    <>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-4">
      <div className="min-w-0">
        <h2 className="text-base font-semibold">What went wrong, and where</h2>
        <p className="text-xs text-muted-foreground">The causes people found when they followed up. Click a bar or a cell to see only those counts on this page.</p>
      </div>
        {top ? <Seg label="Measure" value={measure} onChange={setMeasure} options={[{ value: "count", label: "How often" }, { value: "value", label: "Value (RM)" }]} /> : null}
    </div>
    <div className={cn("grid", grid.length > 0 && "xl:grid-cols-12")}>
    <section aria-label="Causes found" className="flex min-w-0 flex-col gap-4 p-6 xl:col-span-5">
      <h3 className="text-sm font-semibold">Which mistakes happen most</h3>
      {top ? (
        <>
          <p className="text-sm">
            {tied ? (
              first.length <= 3 ? (
                <>
                  <b className="font-semibold">{first.map((r) => r.name).join(first.length === 2 ? " and " : ", ")}</b> are level at the top, {measure === "count" ? `${top.count} each` : `${rm(top.value)} each`}.
                </>
              ) : (
                <>No cause stands out yet.</>
              )
            ) : (
              <>
                <b className="font-semibold">{top.name}</b> {measure === "count" ? "is the most common" : "is worth the most"}, {share(top)}% of {measure === "count" ? "the causes found" : "the value"}.
                {top.topOutletCount > 1 ? ` It happened most at ${top.topOutlet} (${top.topOutletCount} of ${top.count}).` : ""}
              </>
            )}
          </p>
          <div role="img" aria-label={`Causes found: ${data.map((r) => `${r.name} ${r.count} ${r.count === 1 ? "count" : "counts"}, ${rm(r.value)}`).join("; ")}.`} className="relative flex-1" style={{ minHeight: data.length * ROW + X_H_ONLY }}>
            <div className="absolute inset-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} layout="vertical" margin={{ top: 0, right: 72, bottom: 0, left: 0 }}>
                <XAxis type="number" domain={[0, "dataMax"]} tick={false} tickLine={false} axisLine={false} height={X_H_ONLY} label={xTitle(measure === "count" ? "Counts with this cause (count)" : "Value of those counts (RM)")} />
                <YAxis type="category" dataKey="name" width={142} interval={0} tickLine={false} axisLine={{ stroke: "var(--border)" }} tick={{ ...axis, fontSize: 13, fill: "var(--foreground)" }} />
                <Tooltip
                  cursor={{ fill: "var(--muted)" }}
                  content={(p) => {
                    const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: (typeof data)[number] }[] };
                    const r = active && payload?.[0]?.payload;
                    if (!r) return null;
                    return (
                      <div style={box} className="min-w-56 px-3 py-2.5 shadow-sm">
                        <p className="mb-1 font-semibold">{r.name}</p>
                        <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Counts</span><b className="font-semibold">{r.count}</b></p>
                        <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Value, short and over</span><b className="font-semibold">{rm(r.value)}</b></p>
                        <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Most at</span><b className="font-semibold">{r.topOutlet} ({r.topOutletCount})</b></p>
                        <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Most with</span><b className="font-semibold">{r.topItem} ({r.topItemCount})</b></p>
                        <p className="mt-1.5 text-primary">{selected === r.cause ? "Click to show every cause" : "Click to see only these counts"}</p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey={measure} barSize={22} radius={[0, 4, 4, 0]} isAnimationActive={false} cursor="pointer" onClick={(d: unknown) => onPick(((d as { payload?: CauseRow }).payload ?? (d as CauseRow)).cause)}>
                  {data.map((r) => (
                    <Cell key={r.cause} fill={leads(r) ? "var(--primary)" : "var(--muted-foreground)"} fillOpacity={selected && selected !== r.cause ? 0.2 : leads(r) ? 0.92 : 0.5} />
                  ))}
                  <LabelList dataKey={measure} position="right" fontSize={13} fontWeight={600} fill="var(--foreground)" formatter={(v: unknown) => (measure === "count" ? String(v) : `RM ${compact(Number(v))}`)} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            </div>
          </div>
        </>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">No cause has been chosen for these counts yet. Open a count below, choose what caused it and save, and it shows here.</p>
      )}
      {top ? (
        <p className="text-xs text-muted-foreground tabular-nums">
          Based on {known} of {flagged} {flagged === 1 ? "count" : "counts"} to follow up. {known < flagged ? "The rest have no cause yet, so the order can still change." : "Every one has a cause."}
        </p>
      ) : null}
    </section>
    {grid.length ? <CauseHeatmap rows={grid} causes={causes} measure={measure} selectedOutlet={selectedOutlet} selectedCause={selected} onPick={onPickCell} /> : null}
    </div>
    </>
  );
}
