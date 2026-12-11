"use client";

import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { axis, box, compact, formatRm as rm, xTitle, yTitle } from "@/components/chart-kit";

export type GroupRow = { key: string; name: string; sub?: string; count: number; short: number; over: number; selected: boolean };

const tip = (r: GroupRow, extra?: string) => (
  <div style={box} className="min-w-48 px-3 py-2.5 shadow-sm">
    <p className="font-semibold">{r.name}</p>
    {r.sub ? <p className="mb-1 text-muted-foreground">{r.sub}</p> : null}
    <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Counts flagged</span><b className="font-semibold">{r.count} {r.count === 1 ? "count" : "counts"}</b></p>
    <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Short</span><b className="font-semibold">{rm(r.short)}</b></p>
    <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Over</span><b className="font-semibold">{rm(r.over)}</b></p>
    <p className="mt-1.5 text-primary">{extra ?? "Click to look at it"}</p>
  </div>
);
const pickTip = (p: unknown, extra?: string) => {
  const { active, payload } = p as { active?: boolean; payload?: { payload: GroupRow }[] };
  const r = active && payload?.[0]?.payload;
  return r ? tip(r, extra) : null;
};

// Columns that stand upright, one for each outlet or rule, so the names sit under them and read without turning the head.
// "split" stacks what was short (red) on what was over (green). "count" is one column for the number of counts. A click on a column
// narrows the other charts to it; the rest of the columns fade.
export function Columns({ rows, mode, hasSelection, onPick, label, xLabel = "Outlet", height = 300 }: { rows: GroupRow[]; mode: "split" | "count"; hasSelection: boolean; onPick: (key: string) => void; label: string; xLabel?: string; height?: number }) {
  if (!rows.length) return <p className="py-10 text-center text-sm text-muted-foreground">Nothing to show for these filters.</p>;
  const crowded = rows.length > 5;
  const fade = (r: GroupRow) => (hasSelection && !r.selected ? 0.3 : 0.92);
  return (
    <div role="img" aria-label={label} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 18, right: 4, bottom: 0, left: 0 }} barCategoryGap="24%">
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="name"
            interval={0}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            tick={{ ...axis, fill: "var(--foreground)" }}
            angle={crowded ? -35 : 0}
            textAnchor={crowded ? "end" : "middle"}
            height={(crowded ? 70 : 34) + 22}
            label={{ ...xTitle(xLabel), offset: -2 }}
            tickFormatter={(v: string) => (v.length > 14 ? `${v.slice(0, 13)}…` : v)}
          />
          <YAxis tick={axis} tickLine={false} axisLine={false} width={64} label={yTitle(mode === "split" ? "Value flagged (RM)" : "Counts flagged (count)")} tickFormatter={(v) => compact(Number(v))} allowDecimals={false} />
          <Tooltip cursor={{ fill: "var(--muted)" }} content={(p) => pickTip(p)} />
          {mode === "split" ? (
            <>
              <Bar dataKey="short" stackId="s" maxBarSize={44} isAnimationActive={false} cursor="pointer" stroke="var(--card)" strokeWidth={2} onClick={(d: unknown) => onPick(((d as { payload?: GroupRow }).payload ?? (d as GroupRow)).key)}>
                {rows.map((r) => <Cell key={r.key} fill="var(--danger)" fillOpacity={fade(r)} />)}
              </Bar>
              <Bar dataKey="over" stackId="s" maxBarSize={44} radius={[4, 4, 0, 0]} isAnimationActive={false} cursor="pointer" onClick={(d: unknown) => onPick(((d as { payload?: GroupRow }).payload ?? (d as GroupRow)).key)}>
                {rows.map((r) => <Cell key={r.key} fill="var(--success)" fillOpacity={fade(r)} />)}
              </Bar>
            </>
          ) : (
            <Bar dataKey="count" maxBarSize={72} radius={[4, 4, 0, 0]} isAnimationActive={false} cursor="pointer" onClick={(d: unknown) => onPick(((d as { payload?: GroupRow }).payload ?? (d as GroupRow)).key)}>
              {rows.map((r) => <Cell key={r.key} fill="var(--primary)" fillOpacity={fade(r)} />)}
              <LabelList dataKey="count" position="top" fontSize={12} fontWeight={600} fill="var(--foreground)" />
            </Bar>
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const rmTick = (v: number) => (v >= 1000 ? `${v / 1000}k` : String(v));

// Each item as one dot: how many times it was flagged across, how much value was flagged up. An item far to the right keeps coming back
// (a unit that is confusing to count), an item high up is large, and the ones in the top right matter most. The value is on a log scale
// so one huge mistake does not flatten the rest. Red is an item that is mostly short, green mostly over. The largest are named.
export function ItemDots({ rows, hasSelection, onPick, label, height = 320 }: { rows: (GroupRow & { size: number })[]; hasSelection: boolean; onPick: (key: string) => void; label: string; height?: number }) {
  if (!rows.length) return <p className="py-10 text-center text-sm text-muted-foreground">Nothing to show for these filters.</p>;
  const pts = rows.map((r) => ({ ...r, x: r.count, y: Math.max(1, r.size) }));
  const hi = 10 ** Math.ceil(Math.log10(Math.max(10, ...pts.map((p) => p.y)) * 1.0001));
  const lo = 10 ** Math.floor(Math.log10(Math.min(...pts.map((p) => p.y))));
  const ticks: number[] = [];
  for (let t = Math.max(1, lo); t <= hi * 1.0001; t *= 10) ticks.push(t);
  const maxX = Math.max(...pts.map((p) => p.x));
  const named = new Set([...pts].sort((a, b) => b.y - a.y).slice(0, 5).map((p) => p.key));
  const draw = (color: string, data: typeof pts) => (
    <Scatter data={data} fill={color} isAnimationActive={false} cursor="pointer" onClick={(d: unknown) => onPick(((d as { payload?: GroupRow }).payload ?? (d as GroupRow)).key)}>
      {data.map((p) => <Cell key={p.key} fill={color} fillOpacity={hasSelection && !p.selected ? 0.25 : 0.85} stroke={p.selected ? "var(--foreground)" : "var(--card)"} strokeWidth={p.selected ? 2 : 1.5} />)}
      <LabelList
        dataKey="name"
        content={(lp: unknown) => {
          const { x, y, index } = lp as { x?: number; y?: number; index?: number };
          const pt = index === undefined ? undefined : data[index];
          if (!pt || !named.has(pt.key) || x === undefined || y === undefined) return null;
          return (
            <text x={x + 10} y={y + 4} fontSize={11} fontWeight={600} fill="var(--foreground)">
              {pt.name.length > 20 ? `${pt.name.slice(0, 19)}…` : pt.name}
            </text>
          );
        }}
      />
    </Scatter>
  );
  return (
    <div role="img" aria-label={label} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 16, right: 24, bottom: 22, left: 0 }}>
          <CartesianGrid stroke="var(--border)" />
          <XAxis type="number" dataKey="x" name="Times flagged" domain={[0, Math.max(3, maxX + 1)]} allowDecimals={false} tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} label={{ ...xTitle("Times flagged (count)"), offset: -12 }} />
          <YAxis type="number" dataKey="y" name="Value" scale="log" domain={[Math.max(1, lo), hi]} ticks={ticks} allowDataOverflow tick={axis} tickLine={false} axisLine={false} width={72} label={yTitle("Value flagged (RM, log scale)")} tickFormatter={(v) => rmTick(Number(v))} />
          <ZAxis range={[90, 90]} />
          <Tooltip cursor={{ strokeDasharray: "3 3" }} content={(p) => pickTip(p)} />
          {draw("var(--danger)", pts.filter((p) => p.short >= p.over))}
          {draw("var(--success)", pts.filter((p) => p.short < p.over))}
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}
