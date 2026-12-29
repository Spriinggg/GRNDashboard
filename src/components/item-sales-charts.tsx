"use client";

import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis, usePlotArea, useXAxisScale, useYAxisScale } from "recharts";
import { axis, box, X_H, xTitle, yTitle } from "@/components/chart-kit";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { monthAxisTitleOf, monthShort, monthTicksOf, rm, short, units } from "@/lib/item-sales";
import { cn } from "@/lib/utils";

export type Measure = "net" | "units";

// Every axis of every chart here has a title: the month on the bottom, and what the figures are on the sides (DESIGN.md 6.7).
const monthTitle = (months: string[]) => xTitle(monthAxisTitleOf(months));

// A ranked list of the items of one category. The bar is drawn against the category leader, so the list is also the chart. The leader is brand red and the
// rest are grey (DESIGN.md 6.7). Every row has the same three columns (rank, name and bar, figure), so the figures line up down the page. A row is a button.
const RANK_GRID = "grid w-full items-start gap-x-3 rounded-lg px-2 py-2.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";
const RANK_COLS_ITEMS = "grid-cols-[1.75rem_minmax(0,1fr)_7.5rem]";
const RANK_COLS_PARTNERS = "grid-cols-[1.75rem_minmax(0,1fr)_6rem]";
const RANK_NO = "pt-0.5 text-right text-xs leading-5 text-muted-foreground tabular-nums";
const RANK_FIGURE = "flex flex-col items-end text-right leading-5 whitespace-nowrap tabular-nums";
export function TopItems({ rows, measure, picked, onPick, max: leader }: { rows: { name: string; value: number; share: number; rank: number; rpu: number }[]; measure: Measure; picked: string; onPick: (name: string) => void; max: number }) {
  const max = Math.max(1, leader);
  if (!rows.length) return <p className="py-10 text-center text-sm text-muted-foreground">No sales in this category for these months.</p>;
  return (
    <ol className="flex flex-col">
      {rows.map((r) => {
        const on = picked === r.name;
        return (
          <li key={r.name}>
            <button type="button" aria-pressed={on} onClick={() => onPick(on ? "" : r.name)} className={cn(RANK_GRID, RANK_COLS_ITEMS, on && "bg-muted")}>
              <span className={RANK_NO}>{r.rank}</span>
              <span className="flex min-w-0 flex-col gap-1.5">
                <span className="truncate text-sm leading-5 font-medium" title={r.name}>
                  {r.name}
                </span>
                <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <span className={cn("block h-full rounded-full", r.rank === 1 ? "bg-primary" : "bg-muted-foreground/45", on && "bg-foreground")} style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {r.rpu ? `RM ${r.rpu.toFixed(2)} per unit` : "RM per unit n/a"} · {(r.share * 100).toFixed(1)}% of category
                </span>
              </span>
              <span className={RANK_FIGURE}>
                <span className="text-sm font-semibold">{measure === "net" ? rm(r.value) : `${units(r.value)} units`}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export type CatMetric = "net" | "units" | "share";
export const CAT_METRICS: { value: CatMetric; label: string; title: string }[] = [
  { value: "net", label: "Net sales (RM)", title: "Net sales (RM)" },
  { value: "units", label: "Units", title: "Units" },
  { value: "share", label: "Share of net sales", title: "Share of net sales" },
];
// How one figure is written for each metric.
export const catFmt = (m: CatMetric, v: number) => (m === "net" ? rm(v) : m === "units" ? `${units(v)} units` : `${v.toFixed(1)}%`);
const catAxis = (m: CatMetric) => (v: number) => (m === "share" ? `${Math.round(v)}%` : short(v));

// The category (or item) in view is brand red and the others are greys of different strength. A name in the legend is a button that puts it in view.
const GREYS = [0.85, 0.7, 0.55, 0.42, 0.3, 0.22, 0.16];
// The categories of the page have a colour each that never changes (the tokens are in globals.css), so Pizza is the same blue in the chart, the legend and the
// scorecard. The items inside a category are too many for that, so they keep the red-and-greys of the line above.
export const CATEGORY_COLORS: Record<string, string> = { Pizza: "var(--cat-pizza)", Sides: "var(--cat-sides)", Pasta: "var(--cat-pasta)", "Combos and deals": "var(--cat-combo)" };
export function categoryShade(categories: string[], focus: string, c: string) {
  if (c === focus) return "var(--primary)";
  const i = categories.filter((x) => x !== focus).indexOf(c);
  return `color-mix(in oklab, var(--muted-foreground) ${Math.round(GREYS[Math.min(i, GREYS.length - 1)] * 100)}%, var(--card))`;
}

// The words and the colour of a change, so colour is never the only sign (DESIGN.md 6.7). A zero change keeps the normal colour.
export function Change({ now, before }: { now: number; before: number }) {
  if (!before || !now) return <span className="text-muted-foreground">–</span>;
  const d = now / before - 1;
  const pct = `${(Math.abs(d) * 100).toFixed(1)}%`;
  if (Math.abs(d) < 0.0005) return <span className="text-muted-foreground tabular-nums">No change</span>;
  return (
    <span className={cn("inline-flex items-center gap-1 tabular-nums", d > 0 ? "text-success" : "font-medium text-danger")}>
      <span aria-hidden>{d > 0 ? "▲" : "▼"}</span>
      {pct} {d > 0 ? "increase" : "decrease"}
    </span>
  );
}

export function CategoryLegend({ categories, focus, onPick, colors }: { categories: string[]; focus: string; onPick: (c: string) => void; colors?: Record<string, string> }) {
  return (
    <ul className="flex flex-wrap gap-x-1 gap-y-1 text-xs">
      {[focus, ...categories.filter((c) => c !== focus)].map((c) => (
        <li key={c}>
          <button type="button" aria-pressed={c === focus} onClick={() => onPick(c)} className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-1 whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", c === focus ? "font-semibold text-foreground" : "text-muted-foreground")}>
            <i aria-hidden className="inline-block size-3 rounded-[3px]" style={{ background: colors?.[c] ?? categoryShade(categories, focus, c) }} />
            {c}
          </button>
        </li>
      ))}
    </ul>
  );
}

// The same figures as stacked columns: the whole of each month, split by category. For Net sales, Units and Share only. The category in view is the red base.
export function CategoryStack({ months, categories, focus, values, metric, onPick, noun = "category", colors }: { months: string[]; categories: string[]; focus: string; values: Record<string, (number | null)[]>; metric: CatMetric; onPick: (c: string) => void; noun?: string; colors?: Record<string, string> }) {
  const reduce = useReducedMotion();
  const ticks = monthTicksOf(months);
  const data = months.map((m, i) => ({ label: ticks[i], ...Object.fromEntries(categories.map((c) => [c, values[c]?.[i] ?? 0])) }));
  const order = [focus, ...categories.filter((c) => c !== focus)]; // the first is drawn at the bottom
  const title = CAT_METRICS.find((x) => x.value === metric)!.title;
  return (
    <>
      <div role="img" aria-label={`${title} by month, stacked by ${noun}. ${focus} is at the bottom of each column.`} className="h-[340px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} height={X_H} label={monthTitle(months)} />
            <YAxis tick={axis} tickLine={false} axisLine={false} width={66} label={yTitle(metric === "net" ? "Net sales (RM)" : metric === "units" ? "Units sold (qty)" : "Share of net sales (%)")} tickFormatter={catAxis(metric)} domain={metric === "share" ? [0, 100] : [0, "auto"]} />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              content={(p) => {
                const { active, payload, label } = p as unknown as { active?: boolean; payload?: { dataKey: string; value: number; color: string }[]; label?: string };
                if (!active || !payload?.length) return null;
                const total = payload.reduce((s, x) => s + (x.value || 0), 0);
                return (
                  <div style={box} className="min-w-52 px-3 py-2.5 shadow-sm">
                    <p className="mb-1.5 font-semibold">
                      {label}
                      <span className="ml-1.5 font-normal text-muted-foreground">· {title}</span>
                    </p>
                    {[...payload].reverse().map((r) => (
                      <p key={r.dataKey} className={cn("flex items-center justify-between gap-6 py-0.5 tabular-nums", r.dataKey === focus && "font-semibold")}>
                        <span className="flex items-center gap-2">
                          <i aria-hidden className="size-2.5 rounded-[3px]" style={{ background: r.color }} />
                          {r.dataKey}
                        </span>
                        {catFmt(metric, r.value)}
                      </p>
                    ))}
                    <p className="mt-1.5 flex justify-between border-t pt-1.5 font-semibold tabular-nums">
                      <span>Total</span>
                      {catFmt(metric, total)}
                    </p>
                  </div>
                );
              }}
            />
            {order.map((c, i) => (
              <Bar key={c} dataKey={c} stackId="s" fill={colors?.[c] ?? categoryShade(categories, focus, c)} stroke="var(--card)" strokeWidth={1} maxBarSize={44} isAnimationActive={!reduce} radius={i === order.length - 1 ? [4, 4, 0, 0] : 0} cursor="pointer" onClick={() => onPick(c)} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <CategoryLegend categories={categories} focus={focus} onPick={onPick} colors={colors} />
    </>
  );
}

// The same figures for ONE month: a plain bar for each category (or item), biggest first, instead of a stack with a single lonely column.
export function CategoryBars({ month, categories, focus, values, metric, onPick, noun = "category", colors }: { month: string; categories: string[]; focus: string; values: Record<string, (number | null)[]>; metric: CatMetric; onPick: (c: string) => void; noun?: string; colors?: Record<string, string> }) {
  const reduce = useReducedMotion();
  const title = CAT_METRICS.find((x) => x.value === metric)!.title;
  const data = categories.map((c) => ({ name: c, v: values[c]?.[0] ?? 0 })).sort((a, b) => b.v - a.v);
  const fill = (c: string) => colors?.[c] ?? categoryShade(categories, focus, c);
  return (
    <>
      <div role="img" aria-label={`${title} in ${monthShort(month)}, one bar for each ${noun}, biggest first.`} className="h-[340px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 22, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="name" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} height={X_H} interval={0} label={xTitle(`${noun[0].toUpperCase()}${noun.slice(1)}, ${monthShort(month)} ${month.slice(0, 4)}`)} />
            <YAxis tick={axis} tickLine={false} axisLine={false} width={66} label={yTitle(metric === "net" ? "Net sales (RM)" : metric === "units" ? "Units sold (qty)" : "Share of net sales (%)")} tickFormatter={catAxis(metric)} domain={metric === "share" ? [0, 100] : [0, "auto"]} />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              content={(p) => {
                const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: { name: string; v: number } }[] };
                const d = active && payload?.[0]?.payload;
                if (!d) return null;
                return (
                  <div style={box} className="min-w-44 px-3 py-2.5 shadow-sm">
                    <p className="mb-1 font-semibold">{d.name}</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>{title}</span>{catFmt(metric, d.v)}</p>
                  </div>
                );
              }}
            />
            <Bar dataKey="v" maxBarSize={72} radius={[4, 4, 0, 0]} isAnimationActive={!reduce} cursor="pointer" onClick={(d) => onPick((d as unknown as { name: string }).name)} label={{ position: "top", fontSize: 12, fill: "var(--foreground)", formatter: (v: unknown) => (metric === "net" ? `RM ${short(Number(v))}` : metric === "units" ? short(Number(v)) : `${Number(v).toFixed(1)}%`) }}>
              {data.map((d) => (
                <Cell key={d.name} fill={fill(d.name)} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <CategoryLegend categories={data.map((d) => d.name)} focus={focus} onPick={onPick} colors={colors} />
    </>
  );
}

// One item through the months (the last level of the drill-down): columns for net sales or units, and a line for RM per unit on its own axis.
export function ItemMonths({ months, net, units: u, outlets, metric }: { months: string[]; net: number[]; units: number[]; outlets: number[]; metric: "net" | "units" }) {
  const reduce = useReducedMotion();
  const ticks = monthTicksOf(months);
  const data = months.map((m, i) => ({ label: ticks[i], v: metric === "net" ? net[i] : u[i], net: net[i], u: u[i], o: outlets[i], rpu: u[i] && net[i] ? net[i] / u[i] : null }));
  const title = metric === "net" ? "Net sales" : "Units";
  return (
    <>
      <div role="img" aria-label={`${title} by month as columns, with RM per unit as a line.`} className="h-[340px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} height={X_H} label={monthTitle(months)} />
            <YAxis yAxisId="l" tick={axis} tickLine={false} axisLine={false} width={66} label={yTitle(metric === "net" ? "Net sales (RM)" : "Units sold (qty)")} tickFormatter={(v) => short(Number(v))} />
            <YAxis yAxisId="r" orientation="right" tick={axis} tickLine={false} axisLine={false} width={62} label={yTitle("Net sales per unit (RM)", "right")} tickFormatter={(v) => Number(v).toFixed(0)} domain={[0, "auto"]} />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              content={(p) => {
                const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: (typeof data)[number] }[] };
                const d = active && payload?.[0]?.payload;
                if (!d) return null;
                return (
                  <div style={box} className="min-w-48 px-3 py-2.5 shadow-sm">
                    <p className="mb-1.5 font-semibold">{d.label}</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>Net sales</span>{rm(d.net)}</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>Units sold</span>{units(d.u)} units</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>Net sales per unit</span>{d.rpu ? `RM ${d.rpu.toFixed(2)}` : "–"}</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>Outlets selling it</span>{d.o} outlets</p>
                  </div>
                );
              }}
            />
            <Bar yAxisId="l" dataKey="v" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={!reduce} />
            <Line yAxisId="r" type="monotone" dataKey="rpu" stroke="var(--foreground)" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={!reduce} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block size-3 rounded-[3px] bg-primary" />{title} (left axis)</li>
        <li className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-0 w-5 border-t-2 border-foreground" />RM per unit (right axis)</li>
      </ul>
    </>
  );
}

// What else is on the bill. Each row is a partner item: the share of this item's bills that also had it (bar and figure), and under it how many bills and
// how that compares with chance. The same three columns as the ranked list, so the figures line up.
export type PartnerRow = { name: string; co: number; attach: number; lift: number };
export type PartnerSort = "together" | "lift";
// How a partner compares with chance, in words.
export function Likely({ l }: { l: number }) {
  const n = <b className="font-semibold text-foreground">{l.toFixed(1)}×</b>;
  return l >= 1.15 ? <>{n} more likely than average</> : l <= 0.87 ? <>{n} as likely as average</> : <>about as likely as average</>;
}

// The partners of one item. A row is a button that picks the PAIR (the chart and the detail under the list follow it); it does not switch the item.
export function PartnerList({ rows, selected, onPick }: { rows: PartnerRow[]; selected: string; onPick: (name: string) => void }) {
  const max = Math.max(0.0001, ...rows.map((r) => r.attach));
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">Not enough bills with this item to say what goes with it.</p>;
  return (
    <ol className="flex flex-col">
      {rows.map((r, i) => (
        <li key={r.name}>
          <button type="button" aria-pressed={r.name === selected} onClick={() => onPick(r.name)} className={cn(RANK_GRID, RANK_COLS_PARTNERS, r.name === selected && "bg-muted")}>
            <span className={RANK_NO}>{i + 1}</span>
            <span className="flex min-w-0 flex-col gap-1.5">
              <span className="truncate text-sm leading-5 font-medium" title={r.name}>
                {r.name}
              </span>
              <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
                <span className={cn("block h-full rounded-full", r.name === selected ? "bg-primary" : "bg-muted-foreground/45")} style={{ width: `${Math.max(2, (r.attach / max) * 100)}%` }} />
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {units(r.co)} bills together · <Likely l={r.lift} />
              </span>
            </span>
            <span className={RANK_FIGURE}>
              <span className="text-sm font-semibold">{(r.attach * 100).toFixed(1)}%</span>
              <span className="text-xs text-muted-foreground">of bills</span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

// Basket size through the year, for the whole chain: items on a bill (left) and net sales a bill (right).
export function BasketTrend({ months, itemsPerBill, valuePerBill }: { months: string[]; itemsPerBill: number[]; valuePerBill: number[] }) {
  const reduce = useReducedMotion();
  const ticks = monthTicksOf(months);
  const data = months.map((m, i) => ({ label: ticks[i], items: itemsPerBill[i], value: valuePerBill[i] }));
  return (
    <>
      <div role="img" aria-label="Items per bill and net sales per bill, by month, for the whole chain." className="h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} height={X_H} label={monthTitle(months)} />
            <YAxis yAxisId="l" tick={axis} tickLine={false} axisLine={false} width={62} label={yTitle("Items per bill (qty)")} domain={["auto", "auto"]} tickFormatter={(v) => Number(v).toFixed(2)} />
            <YAxis yAxisId="r" orientation="right" tick={axis} tickLine={false} axisLine={false} width={66} label={yTitle("Net sales per bill (RM)", "right")} domain={["auto", "auto"]} tickFormatter={(v) => Number(v).toFixed(0)} />
            <Tooltip
              content={(p) => {
                const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: (typeof data)[number] }[] };
                const d = active && payload?.[0]?.payload;
                if (!d) return null;
                return (
                  <div style={box} className="min-w-44 px-3 py-2.5 shadow-sm">
                    <p className="mb-1.5 font-semibold">{d.label}</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>Items per bill</span>{d.items.toFixed(2)} items</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>Net sales per bill</span>RM {d.value.toFixed(2)}</p>
                  </div>
                );
              }}
            />
            <Line yAxisId="l" type="monotone" dataKey="items" stroke="var(--primary)" strokeWidth={3} dot={false} isAnimationActive={!reduce} />
            <Line yAxisId="r" type="monotone" dataKey="value" stroke="var(--muted-foreground)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={!reduce} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-0 w-5 border-t-[3px] border-primary" />Items per bill (left axis)</li>
        <li className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-0 w-5 border-t-2 border-dashed border-muted-foreground" />Net sales per bill, RM (right axis)</li>
      </ul>
    </>
  );
}

// Real pairing or just popular? One dot for each partner of the item. Right means the partner is on many of the item's bills; up means it is on them more often than
// chance would give (1x is average), so a dot at the top right goes with the item for a reason and is a candidate for a combo, and a dot at the bottom right is only a best
// seller that would be on the bill anyway. The size is the bills together. The partner picked is brand red, the rest grey; a click on a dot picks it (DESIGN.md 6.7).
const DOT_SIZE: [number, number] = [50, 230]; // the area of the smallest and the biggest dot, in square pixels
type Rect = { x: number; y: number; w: number; h: number };
const hits = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
// A long name is cut in its base and keeps its size in brackets, so "US Favourite Beef Pizza (Large)" and "(Regular)" never end up reading the same.
const cutName = (v: string, max: number) => {
  if (v.length <= max) return v;
  const m = v.match(/^(.*?)(\s*\([^)]*\))$/);
  const tail = m ? m[2] : "";
  const room = max - tail.length;
  return m && room >= 8 ? m[1].slice(0, room - 1).trimEnd() + "…" + tail : v.slice(0, max - 1) + "…";
};

// The names beside the dots. Each name tries four places (above, right, left, below) and takes the first that touches no other name, no dot and no edge of the plot, so
// the names never print over each other; the picked one is placed first and the strongest pairings next. A name with no free place is left out (its dot still has the tooltip).
function PairLabels({ data, selected }: { data: { name: string; x: number; y: number; co: number; lift: number }[]; selected: string }) {
  const xs = useXAxisScale() as unknown as ((v: number) => number) | undefined;
  const ys = useYAxisScale() as unknown as ((v: number) => number) | undefined;
  const area = usePlotArea();
  if (!xs || !ys || !area) return null;
  const cos = data.map((d) => d.co);
  const lo = Math.min(...cos);
  const hi = Math.max(...cos);
  const pts = data.map((d) => {
    const size = DOT_SIZE[0] + (hi > lo ? (d.co - lo) / (hi - lo) : 0) * (DOT_SIZE[1] - DOT_SIZE[0]);
    return { d, x: xs(d.x), y: ys(d.y), r: Math.sqrt(size / Math.PI) };
  });
  const H = 14;
  const dotRects: Rect[] = pts.map((p) => ({ x: p.x - p.r - 1, y: p.y - p.r - 1, w: 2 * p.r + 2, h: 2 * p.r + 2 }));
  const placed: Rect[] = [...dotRects];
  const order = [...pts].sort((a, b) => (a.d.name === selected ? -1 : b.d.name === selected ? 1 : b.d.lift - a.d.lift));
  const labels: { key: string; text: string; x: number; y: number; anchor: "start" | "middle" | "end"; bold: boolean }[] = [];
  for (const p of order) {
    const bold = p.d.name === selected;
    const text = cutName(p.d.name, bold ? 36 : 30);
    const w = text.length * (bold ? 6.9 : 5.6) + 6;
    const spots: { rect: Rect; x: number; anchor: "start" | "middle" | "end" }[] = [
      { rect: { x: p.x - w / 2, y: p.y - p.r - 4 - H, w, h: H }, x: p.x, anchor: "middle" },
      { rect: { x: p.x + p.r + 5, y: p.y - H / 2, w, h: H }, x: p.x + p.r + 5, anchor: "start" },
      { rect: { x: p.x - p.r - 5 - w, y: p.y - H / 2, w, h: H }, x: p.x - p.r - 5, anchor: "end" },
      { rect: { x: p.x - w / 2, y: p.y + p.r + 4, w, h: H }, x: p.x, anchor: "middle" },
    ];
    const free = spots.find(({ rect }) => rect.x >= area.x && rect.x + rect.w <= area.x + area.width + 20 && rect.y >= area.y && rect.y + rect.h <= area.y + area.height && !placed.some((q, i) => hits(rect, q) && i !== pts.indexOf(p)));
    if (!free) continue;
    placed.push(free.rect);
    labels.push({ key: p.d.name, text, x: free.x, y: free.rect.y + H - 3, anchor: free.anchor, bold });
  }
  const halo = { paintOrder: "stroke", stroke: "var(--card)", strokeWidth: 3, strokeLinejoin: "round" } as const;
  return (
    <g aria-hidden pointerEvents="none" fontSize={11}>
      {labels.map((l) => (
        <text key={l.key} x={l.x} y={l.y} textAnchor={l.anchor} fontWeight={l.bold ? 700 : 500} fill="var(--foreground)" {...halo}>
          {l.text}
        </text>
      ))}
    </g>
  );
}

export function PartnerScatter({ rows, item, selected, onPick }: { rows: PartnerRow[]; item: string; selected: string; onPick: (name: string) => void }) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">Not enough bills with this item to say what goes with it.</p>;
  const data = rows.map((r) => ({ ...r, x: r.attach * 100, y: r.lift }));
  const xMax = Math.max(...data.map((d) => d.x)) * 1.2;
  const yMax = Math.max(2.6, ...data.map((d) => d.y)) * 1.1;
  return (
    <div className="flex flex-col gap-2">
      <div role="img" aria-label={`Each of the usual partners of ${item}: how many of its bills carry the partner (across) against how much more likely than chance that is (up). ${selected} is highlighted.`} className="h-[400px]">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 14, right: 28, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" />
            <XAxis type="number" dataKey="x" domain={[0, xMax]} tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} height={X_H} label={xTitle("Share of the bills with this item that carry the partner (%)")} tickFormatter={(v) => `${Math.round(v)}%`} />
            <YAxis type="number" dataKey="y" domain={[0, yMax]} tick={axis} tickLine={false} axisLine={false} width={66} label={yTitle("Times more likely than average (×)")} tickFormatter={(v) => `${Number(v).toFixed(1)}×`} />
            <ZAxis type="number" dataKey="co" range={DOT_SIZE} name="Bills together" />
            <ReferenceArea y1={2} y2={yMax} fill="var(--primary)" fillOpacity={0.06} ifOverflow="hidden" />
            <ReferenceLine y={1} stroke="var(--muted-foreground)" strokeDasharray="6 5" />
            <Tooltip
              cursor={{ strokeDasharray: "3 3" }}
              content={(p) => {
                const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: (typeof data)[number] }[] };
                const r = active && payload?.[0]?.payload;
                if (!r) return null;
                return (
                  <div style={box} className="min-w-52 px-3 py-2.5 shadow-sm">
                    <p className="mb-1 font-semibold">{r.name}</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>Bills together</span>{units(r.co)} bills</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>Of the bills with {item}</span>{(r.attach * 100).toFixed(1)}%</p>
                    <p className="flex justify-between gap-6 tabular-nums"><span>Compared with chance</span><b className="font-semibold">{r.lift.toFixed(1)}×</b></p>
                    <p className="mt-1.5 text-primary">Click to pick this pair</p>
                  </div>
                );
              }}
            />
            <Scatter data={data} isAnimationActive={false} cursor="pointer" onClick={(d: unknown) => onPick((d as { name: string }).name)}>
              {data.map((d) => (
                <Cell key={d.name} fill={d.name === selected ? "var(--primary)" : "var(--muted-foreground)"} fillOpacity={d.name === selected ? 0.95 : 0.5} stroke={d.name === selected ? "var(--primary)" : "var(--muted-foreground)"} />
              ))}
            </Scatter>
            <PairLabels data={data} selected={selected} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block size-3 rounded-full bg-primary" />Pair picked in the list</li>
        <li className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block size-3 rounded-full bg-muted-foreground/55" />The other items on the same bills</li>
        <li className="inline-flex items-center gap-1.5">A bigger dot is more bills together</li>
        <li className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-3 w-5 rounded-[3px] border border-primary/20 bg-primary/10" />Strong pairing: 2× or more</li>
        <li className="inline-flex items-center gap-1.5"><i aria-hidden className="inline-block h-0 w-5 border-t-2 border-dashed border-muted-foreground" />An average bill (1×)</li>
      </ul>
    </div>
  );
}
