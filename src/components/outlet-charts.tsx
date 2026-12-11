"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Legend, X_H, X_H_ONLY, axis, box, compact, dm, formatRm, xTitle, yTitle, type LegendItem } from "@/components/chart-kit";
import { Card } from "@/components/ui/card";
import type { Perf } from "@/lib/outlet-perf";

// The same set of graphs for one outlet or for many added together: what is short, when, of what kind, and whether the GRN and the
// food cost hold up. Laid out like the anomaly page: one card, sections split by lines, every graph with its legend underneath.
export type OutletBar = { name: string; short: number; crit: boolean };

const PIE = ["var(--danger)", "var(--warning)", "var(--success)", "var(--foreground)", "var(--primary)", "var(--muted-foreground)"];
const grid = <CartesianGrid vertical={false} stroke="var(--border)" />;
const xAxis = <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} minTickGap={16} height={X_H} label={xTitle("Day")} />;
const rmTip = <Tooltip cursor={{ fill: "var(--muted)" }} contentStyle={box} formatter={(v) => formatRm(Number(v))} />;

function Block({ title, hint, legend, empty, className, children }: { title: string; hint: string; legend?: LegendItem[]; empty?: boolean; className: string; children: React.ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col gap-3 p-6 ${className}`}>
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {empty ? (
        <p className="py-12 text-center text-sm text-muted-foreground">No data for these dates.</p>
      ) : (
        <>
          <div className="min-h-0 flex-1">{children}</div>
          {legend ? <Legend items={legend} /> : null}
        </>
      )}
    </div>
  );
}

const H = 250;

export function OutletCharts({ perf: p, outlets, onPickOutlet }: { perf: Perf; outlets?: OutletBar[]; onPickOutlet?: (name: string) => void }) {
  const counted = p.days.filter((d) => d.counted).length;
  const shortData = p.days.map((d) => ({ label: dm(d.iso), short: d.short === null ? null : Math.round(d.short) }));
  // A day whose food cost falls outside 0 to 100% of sales has a sales or stock figure that does not belong to it, so it is left out of this line.
  const fcOk = (v: number | null) => v !== null && v >= 0 && v <= 100;
  const fcData = p.days.map((d) => ({ label: dm(d.iso), actual: fcOk(d.fcActual) ? +d.fcActual!.toFixed(2) : null, ideal: fcOk(d.fcActual) && d.fcIdeal !== null ? +d.fcIdeal.toFixed(2) : null }));
  const fcSkipped = p.days.filter((d) => d.fcActual !== null && !fcOk(d.fcActual)).length;
  const salesData = p.days.map((d) => ({ label: dm(d.iso), sales: d.sales === null ? null : Math.round(d.sales), used: d.used === null ? null : Math.round(d.used) }));
  const catTotal = p.byCat.reduce((t, c) => t + c.value, 0);
  const catData = p.byCat.slice(0, 6).map((c) => ({ name: c.cat.charAt(0) + c.cat.slice(1).toLowerCase(), value: Math.round(c.value), pct: catTotal ? Math.round((c.value / catTotal) * 100) : 0 }));
  const grnMatched = p.grnTotal - p.grnMissing;
  const grnPct = p.grnTotal ? Math.round((grnMatched / p.grnTotal) * 100) : null;
  const grnPie = [{ name: "Matched", value: grnMatched, color: "var(--success)" }, { name: "Missing", value: p.grnMissing, color: "var(--danger)" }].filter((d) => d.value > 0);
  const dowData = p.byDow.map((d) => ({ day: d.day, short: d.short === null ? null : Math.round(d.short) }));
  const itemData = p.shortItems.map((i) => ({ name: i.name.length > 28 ? i.name.slice(0, 27) + "…" : i.name, value: Math.round(i.value) }));

  const sideBorder = "border-b lg:border-b-0 lg:border-r";
  return (
    <Card className="gap-0 divide-y p-0 shadow-sm">
      <section aria-label="Short and food cost" className="grid lg:grid-cols-12">
        <Block
          className={`lg:col-span-8 ${sideBorder}`}
          title="Stock short each day"
          hint="Value of items the count found under what the system expects. Lower is better."
          empty={!counted}
          legend={[{ color: "var(--danger)", label: "Short (RM)" }]}
        >
          <div role="img" aria-label="Stock short each day" style={{ height: H }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={shortData} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="ocShort" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--danger)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--danger)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                {grid}
                {xAxis}
                <YAxis tick={axis} tickLine={false} axisLine={false} width={64} label={yTitle("Stock short (RM)")} tickFormatter={(v) => compact(Number(v))} />
                {rmTip}
                <Area dataKey="short" name="Short" type="monotone" stroke="var(--danger)" strokeWidth={2} fill="url(#ocShort)" dot={{ r: 2.5, fill: "var(--danger)" }} connectNulls isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Block>
        <Block
          className="lg:col-span-4"
          title="Food cost against ideal"
          hint={`Share of sales spent on food. Actual should stay close to ideal.${fcSkipped ? ` ${fcSkipped} ${fcSkipped === 1 ? "day" : "days"} with figures outside 0 to 100% left out.` : ""}`}
          empty={!fcData.some((d) => d.actual !== null)}
          legend={[{ color: "var(--danger)", shape: "line", label: "Actual" }, { color: "var(--muted-foreground)", shape: "dash", label: "Ideal" }]}
        >
          <div role="img" aria-label="Food cost against ideal" style={{ height: H }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={fcData} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                {grid}
                {xAxis}
                <YAxis tick={axis} tickLine={false} axisLine={false} width={60} label={yTitle("Food cost (% of sales)")} tickFormatter={(v) => `${v}%`} />
                <Tooltip contentStyle={box} formatter={(v) => `${Number(v).toFixed(1)}%`} />
                <Line dataKey="actual" name="Actual" stroke="var(--danger)" strokeWidth={2.5} dot={{ r: 3, strokeWidth: 2, stroke: "var(--card)", fill: "var(--danger)" }} connectNulls isAnimationActive={false} />
                <Line dataKey="ideal" name="Ideal" stroke="var(--muted-foreground)" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Block>
      </section>

      <section aria-label="Kind, GRN and days" className="grid lg:grid-cols-12">
        <Block
          className={`lg:col-span-4 ${sideBorder}`}
          title="Short by stock type"
          hint="Which kind of stock loses the most, as a share of everything short."
          empty={!catData.length}
          legend={catData.map((c, i) => ({ color: PIE[i % PIE.length], shape: "dot" as const, label: `${c.name} ${c.pct}%` }))}
        >
          <div role="img" aria-label="Short by stock type" style={{ height: H }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={catData} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="90%" paddingAngle={2} stroke="none" isAnimationActive={false}>
                  {catData.map((d, i) => (
                    <Cell key={d.name} fill={PIE[i % PIE.length]} />
                  ))}
                </Pie>
                {rmTip}
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Block>
        <Block
          className={`lg:col-span-4 ${sideBorder}`}
          title="GRN matched"
          hint="GRN items found in the stock movement. Missing ones need a look."
          empty={!p.grnTotal}
          legend={[{ color: "var(--success)", shape: "dot", label: `Matched ${grnMatched}` }, { color: "var(--danger)", shape: "dot", label: `Missing ${p.grnMissing}` }]}
        >
          <div role="img" aria-label="GRN matched" className="relative" style={{ height: H }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={grnPie} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="90%" paddingAngle={2} stroke="none" isAnimationActive={false}>
                  {grnPie.map((d) => (
                    <Cell key={d.name} fill={d.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={box} formatter={(v) => `${v} items`} />
              </PieChart>
            </ResponsiveContainer>
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-3xl font-bold tabular-nums">{grnPct === null ? "" : `${grnPct}%`}</p>
          </div>
        </Block>
        <Block
          className="lg:col-span-4"
          title="Which days are worse"
          hint="Average short for each day of the week. The further it reaches, the worse."
          empty={!dowData.some((d) => d.short)}
          legend={[{ color: "var(--danger)", label: "Average short per day (RM)" }]}
        >
          <div role="img" aria-label="Average short by day of the week" style={{ height: H }}>
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={dowData} outerRadius="72%">
                <PolarGrid stroke="var(--border)" />
                <PolarAngleAxis dataKey="day" tick={axis} />
                <PolarRadiusAxis tick={false} axisLine={false} />
                {rmTip}
                <Radar dataKey="short" name="Avg short" stroke="var(--danger)" strokeWidth={2} fill="var(--danger)" fillOpacity={0.25} isAnimationActive={false} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </Block>
      </section>

      <section aria-label="Items and outlets" className="grid lg:grid-cols-12">
        <Block className={`lg:col-span-6 ${sideBorder}`} title="Items most short" hint="The items that lost the most value over these dates." empty={!itemData.length} legend={[{ color: "var(--danger)", label: "Value short (RM)" }]}>
          <div role="img" aria-label="Items most short" style={{ height: Math.max(160, itemData.length * 30 + 24) + 24 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={itemData} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid horizontal={false} stroke="var(--border)" />
                <XAxis type="number" tick={axis} tickLine={false} axisLine={false} height={X_H} label={xTitle("Stock short (RM)")} tickFormatter={(v) => compact(Number(v))} />
                <YAxis type="category" dataKey="name" tick={axis} tickLine={false} axisLine={false} width={170} label={yTitle("Item")} />
                {rmTip}
                <Bar dataKey="value" name="Short" fill="var(--danger)" radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Block>
        {outlets ? (
          <Block
            className="lg:col-span-6"
            title="Short by outlet"
            hint="How short each outlet is over these dates. Click a bar to open the outlet."
            empty={!outlets.length}
            legend={[{ color: "var(--danger)", label: "Has a critical item" }, { color: "var(--warning)", label: "Short, nothing critical" }]}
          >
            <div role="img" aria-label="Short by outlet" style={{ height: Math.max(160, outlets.length * 30 + 24) + 24 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={outlets} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid horizontal={false} stroke="var(--border)" />
                  <XAxis type="number" tick={axis} tickLine={false} axisLine={false} height={X_H} label={xTitle("Stock short (RM)")} tickFormatter={(v) => compact(Number(v))} />
                  <YAxis type="category" dataKey="name" tick={axis} tickLine={false} axisLine={false} width={140} label={yTitle("Outlet")} />
                  {rmTip}
                  <Bar dataKey="short" name="Short" radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false} cursor={onPickOutlet ? "pointer" : undefined} onClick={(d) => onPickOutlet?.((d as unknown as { name: string }).name)}>
                    {outlets.map((r) => (
                      <Cell key={r.name} fill={r.crit ? "var(--danger)" : "var(--warning)"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Block>
        ) : (
          <Block
            className="lg:col-span-6"
            title="Sales and stock used"
            hint="Net sales and the cost of stock the POS took out. The line should rise and fall with the area."
            empty={!salesData.some((d) => d.sales !== null || d.used !== null)}
            legend={[{ color: "var(--primary)", label: "Net sales" }, { color: "var(--foreground)", shape: "line", label: "Stock used" }]}
          >
            <div role="img" aria-label="Sales and stock used" style={{ height: H }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={salesData} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="ocSales" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  {grid}
                  {xAxis}
                  <YAxis tick={axis} tickLine={false} axisLine={false} width={64} label={yTitle("Net sales and stock used (RM)")} tickFormatter={(v) => compact(Number(v))} />
                  {rmTip}
                  <Area dataKey="sales" name="Net sales" type="monotone" stroke="var(--primary)" strokeWidth={2} fill="url(#ocSales)" connectNulls isAnimationActive={false} />
                  <Line dataKey="used" name="Stock used" type="monotone" stroke="var(--foreground)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </Block>
        )}
      </section>
    </Card>
  );
}
