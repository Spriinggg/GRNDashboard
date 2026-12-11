"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Legend, X_H, axis, box, xTitle, yTitle } from "@/components/chart-kit";
import { Tip } from "@/components/tip";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import type { OutletRoll, Totals, TrendPoint } from "@/lib/grn-check";
import { cn } from "@/lib/utils";

// The three views above the GRN cross-check table: how the items split by status, the match rate over time, and the outlets with the most
// differences. They draw the same dates as the table. Every chart has a text description for screen readers and a legend.
const n = (x: number) => x.toLocaleString("en");
const pct = (x: number, of: number) => (of ? (x / of) * 100 : 0);

const SEGMENTS: { key: "matched" | "differs" | "missing" | "unchecked"; label: string; bar: string; tip: string }[] = [
  { key: "matched", label: "Matched", bar: "bg-success", tip: "The system recorded the item under the GRN number, in the same quantity or in another unit." },
  { key: "differs", label: "Quantity differs", bar: "bg-warning", tip: "Recorded under the GRN number in the same unit, but the quantity is different." },
  { key: "missing", label: "Not found in movement", bar: "bg-danger", tip: "The day has a Stock Movement, but no IN record carries this GRN number and item." },
  { key: "unchecked", label: "Not checked yet", bar: "bg-muted-foreground/30", tip: "No Stock Movement is uploaded for the day, so these items have not been matched. This is not an error." },
];

// All the items in one linear bar, split by status, and the share that matched out of the items that could be checked.
export function StatusProgress({ t }: { t: Totals }) {
  const rate = t.checked ? Math.round(pct(t.matched, t.checked)) : null;
  const label = `${n(t.items)} GRN items: ${SEGMENTS.map((s) => `${n(t[s.key])} ${s.label.toLowerCase()}`).join(", ")}.`;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <p className="text-xs text-muted-foreground">Matched to the system</p>
        <p className="font-display text-3xl font-bold tabular-nums">
          {rate === null ? "—" : `${rate}%`}
          <span className="text-lg font-semibold text-muted-foreground"> of {n(t.checked)} checked</span>
        </p>
        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
          {n(t.grns)} {t.grns === 1 ? "GRN" : "GRNs"} on {n(t.days)} delivery {t.days === 1 ? "day" : "days"} · {n(t.items)} items
        </p>
      </div>
      <div role="img" aria-label={label} className="flex h-3 overflow-hidden rounded-full bg-muted">
        {SEGMENTS.map((s) => (t[s.key] ? <span key={s.key} className={s.bar} style={{ width: `${pct(t[s.key], t.items)}%` }} /> : null))}
      </div>
      <ul className="space-y-1.5 text-sm">
        {SEGMENTS.map((s) => (
          <li key={s.key} className="flex items-center justify-between gap-3">
            <Tip text={s.tip} className="gap-2">
              <span className="flex items-center gap-2">
                <i aria-hidden className={cn("inline-block size-2.5 rounded-[3px]", s.bar)} />
                {s.label}
              </span>
            </Tip>
            <span className={cn("tabular-nums", s.key === "missing" && t.missing ? "font-semibold text-danger" : "text-muted-foreground")}>{n(t[s.key])}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Not checked yet is a day with a GRN but no Stock Movement. It is not counted as a mismatch.</p>
      {t.movementOnly ? (
        <Tip block text="The Stock Movement received these items under a GRN number that has no uploaded GRN, so the GRN may not have been uploaded. They are listed in the table with the status 'In movement, GRN not uploaded'. They are not counted as GRN items.">
          <p className="flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm">
            <i aria-hidden className="mt-1.5 inline-block size-2.5 shrink-0 rounded-full bg-warning" />
            <span>
              <b className="font-semibold tabular-nums">{n(t.movementOnly)}</b> {t.movementOnly === 1 ? "item was" : "items were"} received in the movement under a GRN that is not uploaded.
            </span>
          </p>
        </Tip>
      ) : null}
    </div>
  );
}

// The share of checked items that matched, a point for each day (or each week for a long range). A day with nothing checked has no point.
export function MatchTrend({ points }: { points: TrendPoint[] }) {
  const reduce = useReducedMotion();
  const checkedPoints = points.filter((p) => p.rate !== null);
  const weekly = points[0]?.weekly;
  const label = checkedPoints.length
    ? `Match rate ${weekly ? "by week" : "by day"}: ${checkedPoints.map((p) => `${p.label} ${Math.round(p.rate!)} percent of ${p.checked}`).join(", ")}.`
    : "Nothing has been checked yet in these dates.";
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 className="text-base font-semibold">Match rate over time</h3>
        <p className="text-xs text-muted-foreground">Share of checked items that matched, {weekly ? "week by week" : "day by day"}. A day with no Stock Movement has no point.</p>
      </div>
      {checkedPoints.length ? (
        <div role="img" aria-label={label} className="h-[232px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} minTickGap={28} height={X_H} label={xTitle(weekly ? "Week" : "Day")} />
              <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(v) => `${v}%`} tick={axis} tickLine={false} axisLine={false} width={62} label={yTitle("Items matched (% of items checked)")} />
              <Tooltip
                cursor={{ stroke: "var(--border)" }}
                content={(p) => {
                  const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: TrendPoint }[] };
                  const d = active && payload?.[0]?.payload;
                  if (!d) return null;
                  return (
                    <div style={box} className="px-3 py-2">
                      <p className="mb-1 font-semibold">{d.label}</p>
                      {d.rate === null ? (
                        <p className="text-muted-foreground">Nothing checked. {n(d.unchecked)} items have no Stock Movement yet.</p>
                      ) : (
                        <>
                          <p className="tabular-nums">
                            <b>{Math.round(d.rate)}%</b> matched ({n(d.matched)} of {n(d.checked)} items)
                          </p>
                          {d.unchecked ? <p className="text-muted-foreground tabular-nums">{n(d.unchecked)} not checked yet</p> : null}
                        </>
                      )}
                    </div>
                  );
                }}
              />
              <Line type="linear" dataKey="rate" stroke="var(--primary)" strokeWidth={2} dot={{ r: 3, fill: "var(--primary)", strokeWidth: 0 }} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={!reduce} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="flex h-52 items-center justify-center rounded-lg bg-muted/50 px-4 text-center text-sm text-muted-foreground">Nothing has been checked in these dates yet, because no Stock Movement is uploaded for the days that have a GRN.</p>
      )}
      <Legend items={[{ color: "var(--primary)", shape: "line", label: "Match rate" }]} />
    </div>
  );
}

// The outlets with the most items that did not match, as progress bars: green is what matched, red is what did not. Click an outlet to filter the table.
export function OutletProgress({ rows, selected, onPick }: { rows: OutletRoll[]; selected: string; onPick: (key: string) => void }) {
  const shown = rows.filter((r) => r.checked > 0).slice(0, 8);
  const label = shown.length ? `Outlets with the most differences: ${shown.map((r) => `${r.name} ${r.issues} of ${r.checked}`).join(", ")}.` : "No outlet has checked items yet.";
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 className="text-base font-semibold">Outlets with the most differences</h3>
        <p className="text-xs text-muted-foreground">Items that did not match, out of the items checked. Click an outlet to filter the table.</p>
      </div>
      {shown.length ? (
        <ul aria-label={label} className="grid gap-x-8 gap-y-2 md:grid-cols-2">
          {shown.map((r) => (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => onPick(selected === r.key ? "" : r.key)}
                aria-pressed={selected === r.key}
                className={cn("grid w-full grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3 rounded-md px-1.5 py-1 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", selected === r.key && "bg-muted")}
              >
                <span className={cn("truncate", selected === r.key ? "font-semibold" : "font-medium")} title={r.name}>
                  {r.name}
                </span>
                <span className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span className="bg-success" style={{ width: `${pct(r.matched, r.checked)}%` }} />
                  <span className="bg-danger" style={{ width: `${pct(r.issues, r.checked)}%` }} />
                </span>
                <span className={cn("text-xs tabular-nums", r.issues ? "font-medium text-danger" : "text-muted-foreground")}>
                  {n(r.issues)}/{n(r.checked)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">No outlet has items checked in these dates.</p>
      )}
      <Legend items={[{ color: "var(--success)", shape: "box", label: "Matched" }, { color: "var(--danger)", shape: "box", label: "Quantity differs or not found" }]} />
    </div>
  );
}
