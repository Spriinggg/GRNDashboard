"use client";

import { useEffect, useMemo } from "react";
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Legend, X_H, axis, box, compact, dm, qty, signed, xTitle, yTitle } from "@/components/chart-kit";
import { useData } from "@/components/data-provider";
import { toIsoDate } from "@/lib/calc";
import { median, timeline } from "@/lib/anomaly";
import type { FlaggedLine } from "@/lib/anomaly";
import { formatDate } from "@/lib/date-span";
import { addDaysIso } from "@/lib/today";

// One item at one outlet around a flagged count: what the system held and what was counted on each day it was counted, with a dashed line for
// a usual day, so a typing mistake shows as a spike. The days around the count are loaded from Supabase when they are not loaded yet.
export function ItemTimeline({ pick }: { pick: FlaggedLine }) {
  const { store, ensureRange } = useData();
  useEffect(() => {
    void ensureRange({ from: addDaysIso(pick.iso, -14), to: addDaysIso(pick.iso, 14) });
  }, [pick, ensureRange]);

  const line = useMemo(() => {
    const days = Object.values(store)
      .filter((d) => d.ok === pick.ok)
      .map((d) => ({ iso: toIsoDate(d.date), items: d.items }));
    const points = timeline(days, pick.code, { around: pick.iso, spanDays: 14 });
    const unit = days.flatMap((d) => d.items ?? []).find((i) => i.code === pick.code)?.uom ?? "";
    return { points, unit, typical: median(points.filter((p) => p.iso !== pick.iso).map((p) => p.phys)) };
  }, [pick, store]);

  return (
    <>
          {line && line.points.length ? (
            <>
              {(() => {
                const at = line.points.find((p) => p.iso === pick.iso);
                const u = line.unit;
                return (
                  <p className="text-sm tabular-nums">
                    {pick.rm > 0 ? (
                      <>
                        Counted <b className="font-semibold">{qty(at?.phys ?? 0)} {u}</b> on {formatDate(pick.iso)}, against <b className="font-semibold">{qty(line.typical)} {u}</b> on a usual day. That is {signed(pick.rm)}.
                      </>
                    ) : (
                      <>
                        The system held <b className="font-semibold">{qty(at?.sys ?? 0)} {u}</b> on {formatDate(pick.iso)} but <b className="font-semibold">{qty(at?.phys ?? 0)} {u}</b> was counted, against <b className="font-semibold">{qty(line.typical)} {u}</b> on a usual day. That is {signed(pick.rm)}.
                      </>
                    )}
                  </p>
                );
              })()}
              <div role="img" aria-label={`${pick.item} at ${pick.outlet}: system quantity and counted quantity on each counted day around ${formatDate(pick.iso)}.`} className="h-[292px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={line.points} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="iso" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} tickFormatter={dm} height={X_H} label={xTitle("Day counted")} />
                    <YAxis tick={axis} tickLine={false} axisLine={false} width={68} label={yTitle(line.unit ? `Quantity (${line.unit})` : "Quantity (qty)")} tickFormatter={(v) => compact(Number(v))} />
                    <Tooltip
                      cursor={{ stroke: "var(--border)" }}
                      content={(p) => {
                        const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: { iso: string; sys: number; phys: number } }[] };
                        const d = active && payload?.[0]?.payload;
                        if (!d) return null;
                        return (
                          <div style={box} className="min-w-48 px-3 py-2.5 shadow-sm">
                            <p className="mb-1 font-semibold">{formatDate(d.iso)}</p>
                            <p className="flex justify-between gap-6 tabular-nums">
                              <span className="text-muted-foreground">System</span>
                              <b className="font-semibold">
                                {qty(d.sys)} {line.unit}
                              </b>
                            </p>
                            <p className="flex justify-between gap-6 tabular-nums">
                              <span className="text-muted-foreground">Counted</span>
                              <b className="font-semibold">
                                {qty(d.phys)} {line.unit}
                              </b>
                            </p>
                          </div>
                        );
                      }}
                    />
                    <ReferenceLine y={line.typical} stroke="var(--foreground)" strokeOpacity={0.5} strokeDasharray="4 4" />
                    <Line type="linear" dataKey="sys" stroke="var(--muted-foreground)" strokeWidth={2} dot={{ r: 3, fill: "var(--muted-foreground)" }} isAnimationActive={false} />
                    <Line type="linear" dataKey="phys" stroke="var(--primary)" strokeWidth={2} dot={{ r: 3, fill: "var(--primary)" }} isAnimationActive={false} />
                    {line.points.some((p) => p.iso === pick.iso) ? <ReferenceDot x={pick.iso} y={line.points.find((p) => p.iso === pick.iso)!.phys} r={7} fill="none" stroke="var(--primary)" strokeWidth={2} /> : null}
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <Legend items={[{ kind: "counted", label: "Counted" }, { kind: "system", label: "System" }, { kind: "typical", label: "Counted on a usual day" }]} />
            </>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">Loading the days around {formatDate(pick.iso)}…</p>
          )}
    </>
  );
}
