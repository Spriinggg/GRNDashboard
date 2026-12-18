"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { Legend, X_H, axis, box, compact, dm, formatRm as rm, qty, signed, xTitle, yTitle } from "@/components/chart-kit";
import { useData } from "@/components/data-provider";
import { DateRangeFilter } from "@/components/date-range-filter";
import type { DatePreset } from "@/components/date-range-filter";
import { FilterSelect } from "@/components/filter-select";
import type { SelectOption } from "@/components/filter-select";
import { ItemTimeline } from "@/components/item-timeline";
import { Kpis } from "@/components/kpi-strip";
import { LoadRing } from "@/components/load-ring";
import { LoadingDays } from "@/components/loading-days";
import { PageSkeleton } from "@/components/page-skeleton";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSearch } from "@/components/sales-ui";
import { SortHead, TablePagination } from "@/components/table-parts";
import { Columns, ItemDots } from "@/components/anomaly-charts";
import type { GroupRow } from "@/components/anomaly-charts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { useAppliedSpan } from "@/hooks/use-applied-span";
import { useTableView } from "@/hooks/use-table-view";
import { anomalyKey, countLinesOf } from "@/lib/anomaly-lines";
import { REASONS, detectAnomalies, reasonLabel, reasonShort } from "@/lib/anomaly-detect";
import type { Anomaly, Reason } from "@/lib/anomaly-detect";
import { byPeriod, chooseUnit, groupTop, periodKey, periodLabel, summarize } from "@/lib/anomaly-stats";
import { HQ } from "@/lib/hq-outlets";
import { NO_SPAN, datePresets, dowText, formatDate, fromIso, inFilter, isOpen, spanFromQuery, spanText, todaySpan } from "@/lib/date-span";
import type { DateSpan, Dow } from "@/lib/date-span";
import { addDaysIso, todayIso } from "@/lib/today";
import { cn } from "@/lib/utils";

const qtyTick = (v: number) => (v >= 1000 ? compact(v) : String(+v.toPrecision(2)));
type Dir = "all" | "short" | "over";
const ANY = "__any__";
const DIR_OPTIONS: SelectOption<Dir>[] = [
  { value: "all", label: "Short and over" },
  { value: "short", label: "Short only" },
  { value: "over", label: "Over only" },
];

// A flagged count is one that looks like a data entry mistake (see lib/anomaly-detect). This page looks at all of them: how many, how big, where
// and when, which rule flagged them, and what the item looked like around each one. Nothing here changes the data.
export default function AnomalyVariance() {
  const { store, ensureRange, load } = useData();
  // `want` is the dates picked; `span` is the dates drawn, which change once the days of those dates have arrived (see hooks/use-applied-span.ts).
  const [want, setSpan] = useState<DateSpan>(todaySpan);
  // A link from Profit & loss carries the dates ("?from=...&to=..."), so the page opens on those days; otherwise it stays on today. The address is read
  // after the page has mounted, because when the person arrives by clicking a link the address is not updated yet while the page is first built.
  useEffect(() => {
    const linked = spanFromQuery(window.location.search);
    if (linked) setSpan(linked);
  }, []);
  // The days of the dates and two weeks either side, so a count that is undone by another just outside the dates (the "reversal" rule looks 14 days) is still found.
  const loadSpan = useCallback(
    (w: DateSpan) => ensureRange({ from: w.from ? addDaysIso(w.from, -14) : "", to: w.to ? addDaysIso(w.to, 14) : "" }),
    [ensureRange],
  );
  const { span, ready, busy } = useAppliedSpan(want, loadSpan);
  const [dow, setDow] = useState<Dow>("all");
  const [q, setQ] = useState("");
  const [dir, setDir] = useState<Dir>("all");
  // Choosing a bar in one chart narrows the others, in any order. Choosing it again lets go.
  const [selO, setSelO] = useState<string | null>(null);
  const [selI, setSelI] = useState<string | null>(null);
  const [selR, setSelR] = useState<Reason | null>(null);
  const [selP, setSelP] = useState<string | null>(null);
  const [pick, setPick] = useState<Anomaly | null>(null);
  // The filters of the table itself, on top of everything chosen above it.
  const [tq, setTq] = useState("");
  const [tOutlet, setTOutlet] = useState(ANY);
  const [tUom, setTUom] = useState(ANY);
  const [tRule, setTRule] = useState(ANY);
  const [tDir, setTDir] = useState<Dir>("all");

  const lines = useMemo(() => countLinesOf(store), [store]);
  const anomalies = useMemo(() => detectAnomalies(lines), [lines]);
  const flaggedKeys = useMemo(() => new Set(anomalies.map(anomalyKey)), [anomalies]);

  const needle = q.trim().toLowerCase();
  const inScope = useMemo(
    () =>
      anomalies.filter(
        (a) =>
          inFilter(a.iso, span, dow) &&
          (dir === "all" || (dir === "short" ? a.rm < 0 : a.rm > 0)) &&
          (!needle || `${a.outlet} ${a.item} ${a.code} ${a.iso} ${formatDate(a.iso)} ${a.reasons.map(reasonLabel).join(" ")}`.toLowerCase().includes(needle)),
      ),
    [anomalies, span, dow, dir, needle],
  );

  // The days the dates cover decide whether the chart is by day, by week or by month.
  const unit = useMemo(() => {
    const isos = inScope.map((a) => a.iso).sort();
    const from = span.from || isos[0];
    const to = span.to || isos[isos.length - 1];
    if (!from || !to) return "day" as const;
    return chooseUnit(Math.round((fromIso(to).getTime() - fromIso(from).getTime()) / 86_400_000) + 1);
  }, [inScope, span]);

  // Every chart is narrowed by what is chosen in the others, but not by its own choice, so the other bars stay in view.
  const narrow = (skip: "o" | "i" | "r" | "p" | null) =>
    inScope.filter(
      (a) =>
        (skip === "o" || selO === null || a.ok === selO) &&
        (skip === "i" || selI === null || a.code === selI) &&
        (skip === "r" || selR === null || a.reasons.includes(selR)) &&
        (skip === "p" || selP === null || periodKey(a.iso, unit) === selP),
    );
  const focus = useMemo(() => narrow(null), [inScope, selO, selI, selR, selP, unit]); // eslint-disable-line react-hooks/exhaustive-deps

  const sum = useMemo(() => summarize(focus), [focus]);
  const totalShort = useMemo(() => lines.filter((l) => l.rm < 0 && inFilter(l.iso, span, dow)).reduce((s, l) => s - l.rm, 0), [lines, span, dow]);
  const shareOfShort = totalShort > 0 ? sum.short / totalShort : null;

  const trend = useMemo(() => byPeriod(narrow("p"), unit), [inScope, selO, selI, selR, unit]); // eslint-disable-line react-hooks/exhaustive-deps
  const outletRows: GroupRow[] = useMemo(
    () => groupTop(narrow("o"), (a) => a.ok, (a) => a.outlet, 10).map((g) => ({ key: g.key, name: g.label, count: g.count, short: g.short, over: g.over, selected: selO === g.key })),
    [inScope, selI, selR, selP, selO, unit], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const itemRows = useMemo(
    () => groupTop(narrow("i"), (a) => a.code, (a) => a.item, 24).map((g) => ({ key: g.key, name: g.label, sub: g.key, count: g.count, short: g.short, over: g.over, size: g.size, selected: selI === g.key })),
    [inScope, selO, selR, selP, selI, unit], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const reasonRows: GroupRow[] = useMemo(() => {
    const base = narrow("r");
    return REASONS.map((r) => {
      const of = base.filter((a) => a.reasons.includes(r));
      const sm = summarize(of);
      return { key: r, name: reasonShort(r), sub: reasonLabel(r), count: of.length, short: sm.short, over: sm.over, selected: selR === r };
    }).filter((r) => r.count > 0);
  }, [inScope, selO, selI, selP, selR, unit]); // eslint-disable-line react-hooks/exhaustive-deps

  // System against counted, both on a log scale: a count that is fine sits on the diagonal, a typing mistake sits far from it.
  const scatter = useMemo(() => {
    const flagged: { x: number; y: number; a: Anomaly }[] = [];
    const normal: { x: number; y: number }[] = [];
    const flaggedList = new Map(focus.map((a) => [anomalyKey(a), a]));
    const pool = lines.filter((l) => l.sys > 0 && l.phys > 0 && inFilter(l.iso, span, dow));
    const step = Math.max(1, Math.ceil(pool.length / 1500));
    pool.forEach((l, i) => {
      const f = flaggedList.get(anomalyKey(l));
      if (f) flagged.push({ x: l.sys, y: l.phys, a: f });
      else if (!flaggedKeys.has(anomalyKey(l)) && i % step === 0) normal.push({ x: l.sys, y: l.phys });
    });
    const all = [...flagged, ...normal];
    const hi = Math.max(1, ...all.map((p) => Math.max(p.x, p.y)));
    const lo = Math.min(1, ...all.map((p) => Math.min(p.x, p.y)));
    const lo10 = Math.max(0.001, 10 ** Math.floor(Math.log10(lo)));
    const hi10 = 10 ** Math.ceil(Math.log10(hi));
    // A tick at each power of ten, so the log scale reads as 0.1, 1, 10, 100.
    const ticks: number[] = [];
    for (let t = lo10; t <= hi10 * 1.0001; t *= 10) ticks.push(t);
    return { flagged, normal, lo: lo10, hi: hi10, ticks };
  }, [lines, focus, flaggedKeys, span, dow]);

  const tableRows = useMemo(() => {
    const t = tq.trim().toLowerCase();
    return focus.filter(
      (a) =>
        (tOutlet === ANY || a.ok === tOutlet) &&
        (tUom === ANY || a.uom === tUom) &&
        (tRule === ANY || a.reasons.includes(tRule as Reason)) &&
        (tDir === "all" || (tDir === "short" ? a.rm < 0 : a.rm > 0)) &&
        (!t || `${a.outlet} ${a.item} ${a.code} ${a.uom} ${formatDate(a.iso)} ${a.reasons.map(reasonLabel).join(" ")}`.toLowerCase().includes(t)),
    );
  }, [focus, tq, tOutlet, tUom, tRule, tDir]);
  const tNarrowed = tq.trim() !== "" || tOutlet !== ANY || tUom !== ANY || tRule !== ANY || tDir !== "all";
  const clearTable = () => {
    setTq("");
    setTOutlet(ANY);
    setTUom(ANY);
    setTRule(ANY);
    setTDir("all");
  };
  const tOutletOptions: SelectOption<string>[] = [{ value: ANY, label: "All outlets", meta: String(focus.length) }, ...groupTop(focus, (a) => a.ok, (a) => a.outlet, 100).sort((a, b) => a.label.localeCompare(b.label)).map((g) => ({ value: g.key, label: g.label, meta: String(g.count) }))];
  const uoms = [...new Set(focus.map((a) => a.uom || "–"))].sort();
  const tUomOptions: SelectOption<string>[] = [{ value: ANY, label: "All units", meta: String(focus.length) }, ...uoms.map((u) => ({ value: u === "–" ? "" : u, label: u, meta: String(focus.filter((a) => (a.uom || "–") === u).length) }))];
  const tRuleOptions: SelectOption<string>[] = [{ value: ANY, label: "All rules", meta: String(focus.length) }, ...REASONS.map((r) => ({ value: r, label: reasonLabel(r), meta: String(focus.filter((a) => a.reasons.includes(r)).length) })).filter((o) => o.meta !== "0")];

  const tv = useTableView(tableRows, {
    pageSize: 10,
    resetKey: `${span.from}|${span.to}|${dow}|${q}|${dir}|${selO}|${selI}|${selR}|${selP}|${tq}|${tOutlet}|${tUom}|${tRule}|${tDir}`,
    sorts: { uom: (a) => a.uom, day: (a) => a.iso, outlet: (a) => a.outlet, item: (a) => a.item, sys: (a) => a.sys, phys: (a) => a.phys, rm: (a) => a.rm, size: (a) => Math.abs(a.rm) },
  });

  const clearPicks = () => {
    setSelO(null);
    setSelI(null);
    setSelR(null);
    setSelP(null);
  };
  const reset = () => {
    clearPicks();
    setSpan(NO_SPAN);
    setDow("all");
    setQ("");
    setDir("all");
    setPick(null);
  };
  const toggle = <T,>(set: (f: (v: T | null) => T | null) => void) => (k: T) => set((v) => (v === k ? null : k));
  const outletName = outletRows.find((r) => r.key === selO)?.name ?? inScope.find((a) => a.ok === selO)?.outlet ?? selO;
  const itemName = inScope.find((a) => a.code === selI)?.item ?? selI;

  const outletOptions: SelectOption<string>[] = [{ value: ANY, label: "All outlets" }, ...groupTop(inScope, (a) => a.ok, (a) => a.outlet, 100).sort((a, b) => a.label.localeCompare(b.label)).map((g) => ({ value: g.key, label: g.label, meta: String(g.count) }))];
  const presets: DatePreset[] = datePresets();
  const isoMax = todayIso();
  const periodText = isOpen(span) ? "all loaded days" : spanText(span);

  const chips = [
    ...(selO !== null ? [{ key: "o", label: `Outlet: ${outletName}`, onClear: () => setSelO(null) }] : []),
    ...(selI !== null ? [{ key: "i", label: `Item: ${itemName}`, onClear: () => setSelI(null) }] : []),
    ...(selR !== null ? [{ key: "r", label: `Rule: ${reasonLabel(selR)}`, onClear: () => setSelR(null) }] : []),
    ...(selP !== null ? [{ key: "p", label: `${unit === "month" ? "Month" : unit === "week" ? "Week" : "Day"}: ${periodLabel(selP, unit)}`, onClear: () => setSelP(null) }] : []),
    ...(!isOpen(want) ? [{ key: "span", label: `Days: ${spanText(want)}`, onClear: () => setSpan(NO_SPAN) }] : []),
    ...(dow !== "all" ? [{ key: "dow", label: dowText(dow), onClear: () => setDow("all") }] : []),
    ...(dir !== "all" ? [{ key: "dir", label: dir === "short" ? "Short only" : "Over only", onClear: () => setDir("all") }] : []),
    ...(q ? [{ key: "q", label: `Search: “${q}”`, onClear: () => setQ("") }] : []),
  ];

  // The first time, wait for the days of the dates, so nothing is drawn from half the days.
  if (!ready) return <PageSkeleton load={load} />;

  const header = (
    <>
      <PageHeader title="Anomaly variance" subtitle={<span className="text-base">Counts that look like data entry mistakes. They are flagged, never removed: they stay in the data and in the Food variance figures.</span>} />
      <LoadingDays />
    </>
  );

  const filters = (
    <FilterBar active={chips} onClearAll={reset} summary={`${inScope.length} flagged ${inScope.length === 1 ? "count" : "counts"} · ${periodText} · ${HQ.hqCount} HQ outlets`}>
      <FilterSearch value={q} onChange={setQ} placeholder="Search outlet, item or rule" />
      <DateRangeFilter label="Days" value={want} onChange={setSpan} min={new Date(2026, 0, 1)} max={fromIso(isoMax)} dow={dow} onDowChange={setDow} presets={presets} />
      {busy ? (
        <span role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-muted-foreground">
          <LoadRing value={null} size={16} />
          Loading the days for these dates…
        </span>
      ) : null}
      <FilterSelect boxed label="Outlet" value={selO ?? ANY} onChange={(v) => setSelO(v === ANY ? null : v)} options={outletOptions} />
      <FilterSelect boxed label="Direction" value={dir} onChange={setDir} options={DIR_OPTIONS} />
    </FilterBar>
  );

  if (!inScope.length) {
    return (
      <>
        {header}
        {filters}
        <Card className="gap-0 p-0 shadow-sm">
          <div className="px-4 py-12 text-center">
            <p className="font-semibold">No flagged counts for these choices</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              Nothing in the loaded stock counts looks like a data entry mistake for {periodText}
              {chips.length > 1 ? " with the other filters" : ""}. The page opens on today, so it is empty until today&apos;s stock count is uploaded.
            </p>
            <Button className="mt-4" onClick={reset}>
              Show all days
            </Button>
          </div>
        </Card>
      </>
    );
  }

  return (
    <>
      {header}
      {filters}

      <section aria-label="Summary">
        <Kpis
          label="Anomaly summary"
          columns={4}
          stacked
          kpis={[
            { key: "count", count: String(sum.count), label: `flagged ${sum.count === 1 ? "count" : "counts"} · ${sum.items} ${sum.items === 1 ? "item" : "items"}`, note: "A count is flagged when it is RM 1,000 or more away from the system in a day, when the counted and system quantity are 100 times apart, or when an opposite count of the same size cancels it within 14 days." },
            { key: "short", count: rm(sum.short), label: "flagged short", note: "What the flagged counts found under what the system expects. This is included in the Food variance short figure." },
            { key: "over", count: rm(sum.over), label: "flagged over", note: "What the flagged counts found above what the system expects." },
            { key: "share", count: shareOfShort === null ? "n/a" : `${Math.round(shareOfShort * 100)}%`, label: `of all short is flagged · ${sum.outlets} of ${HQ.hqCount} outlets`, note: "Flagged short divided by all the short in the same dates. A high share means the short figure is driven by a few counts to check, not by many small gaps." },
          ]}
        />
      </section>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="When and why" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-8 lg:border-r lg:border-b-0">
            <div>
              <h2 className="text-base font-semibold">Flagged counts over time</h2>
              <p className="text-xs text-muted-foreground">
                The size of the flagged counts for each {unit}, short in red and over in green. Click a point to look at that {unit}.
              </p>
            </div>
            <div role="img" aria-label={`Flagged counts for each ${unit}: ${trend.length} ${unit}s, short and over.`} className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={trend}
                  margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
                  style={{ cursor: "pointer" }}
                  onClick={(st: unknown) => {
                    const i = Number((st as { activeTooltipIndex?: number | string }).activeTooltipIndex);
                    if (trend[i]) toggle(setSelP)(trend[i].key);
                  }}
                >
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="key" tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} tickFormatter={(k: string) => (unit === "month" ? periodLabel(k, unit).slice(0, 3) : dm(k))} interval={trend.length > 12 ? Math.ceil(trend.length / 8) - 1 : 0} height={X_H} label={xTitle(unit === "month" ? "Month" : "Day")} />
                  <YAxis tick={axis} tickLine={false} axisLine={false} width={64} label={yTitle("Value flagged (RM)")} tickFormatter={(v) => compact(Number(v))} />
                  <Tooltip
                    cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
                    content={(p) => {
                      const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: { key: string; short: number; over: number; count: number } }[] };
                      const b = active && payload?.[0]?.payload;
                      if (!b) return null;
                      return (
                        <div style={box} className="min-w-52 px-3 py-2.5 shadow-sm">
                          <p className="mb-1 font-semibold">{periodLabel(b.key, unit)}</p>
                          <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Counts flagged</span><b className="font-semibold">{b.count} {b.count === 1 ? "count" : "counts"}</b></p>
                          <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Short</span><b className="font-semibold">{rm(b.short)}</b></p>
                          <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Over</span><b className="font-semibold">{rm(b.over)}</b></p>
                          <p className="mt-1.5 text-primary">{selP === b.key ? `Click to show every ${unit}` : `Click to look at this ${unit}`}</p>
                        </div>
                      );
                    }}
                  />
                  {selP !== null ? <ReferenceLine x={selP} stroke="var(--foreground)" strokeOpacity={0.35} strokeDasharray="4 4" /> : null}
                  {(["short", "over"] as const).map((k) => (
                    <Line
                      key={k}
                      type="linear"
                      dataKey={k}
                      stroke={k === "short" ? "var(--danger)" : "var(--success)"}
                      strokeWidth={2.5}
                      dot={{ r: 3.5, strokeWidth: 2, stroke: "var(--card)", fill: k === "short" ? "var(--danger)" : "var(--success)" }}
                      activeDot={{ r: 6, strokeWidth: 2, stroke: "var(--card)" }}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <Legend items={[{ kind: "short-line", label: "Short (counted under the system)" }, { kind: "over-line", label: "Over (counted above the system)" }]} />
          </div>
          <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-4">
            <div>
              <h2 className="text-base font-semibold">Why they were flagged</h2>
              <p className="text-xs text-muted-foreground">How many counts each rule found. A count can be found by more than one rule. Click a column to look at it.</p>
            </div>
            <Columns rows={reasonRows} mode="count" xLabel="Rule" hasSelection={selR !== null} onPick={(k) => toggle<Reason>(setSelR)(k as Reason)} label="Counts flagged by each rule." height={260} />
            <Legend items={[{ color: "var(--primary)", label: "Counts flagged (count)" }]} />
          </div>
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="Where" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-6 lg:border-r lg:border-b-0">
            <div>
              <h2 className="text-base font-semibold">Flagged, by outlet</h2>
              <p className="text-xs text-muted-foreground">The ten outlets with the most flagged value, short in red on over in green. Click a column to look at it.</p>
            </div>
            <Columns rows={outletRows} mode="split" hasSelection={selO !== null} onPick={(k) => toggle<string>(setSelO)(k)} label={`Flagged value by outlet, short and over. Largest is ${outletRows[0]?.name ?? "none"}.`} />
            <Legend items={[{ kind: "danger", label: "Short" }, { kind: "over", label: "Over" }]} />
          </div>
          <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-6">
            <div>
              <h2 className="text-base font-semibold">Flagged, by item</h2>
              <p className="text-xs text-muted-foreground">Each dot is an item: how many times it was flagged across, how much value was flagged up (log scale). Dots to the right keep coming back, which points to a unit that is confusing to count. Click a dot to look at it.</p>
            </div>
            <ItemDots rows={itemRows} hasSelection={selI !== null} onPick={(k) => toggle<string>(setSelI)(k)} label={`Flagged value by item. Largest is ${itemRows[0]?.name ?? "none"}.`} />
            <Legend items={[{ kind: "dot-danger", label: "Mostly short" }, { kind: "dot-over", label: "Mostly over" }]} />
          </div>
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="System against counted and one item over time" className="grid lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:border-r lg:border-b-0">
          <div>
            <h2 className="text-base font-semibold">System against counted</h2>
            <p className="text-xs text-muted-foreground">Each dot is one item on one day, both axes on a log scale. A normal count sits on the diagonal. A flagged count sits far from it. Click a red dot to see its item.</p>
          </div>
          <div role="img" aria-label={`${scatter.flagged.length} flagged counts and ${scatter.normal.length} other counts, system quantity against counted quantity.`} className="h-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: 0 }}>
                <CartesianGrid stroke="var(--border)" />
                <XAxis type="number" dataKey="x" name="System" scale="log" domain={[scatter.lo, scatter.hi]} ticks={scatter.ticks} allowDataOverflow tick={axis} tickLine={false} axisLine={{ stroke: "var(--border)" }} tickFormatter={(v) => qtyTick(Number(v))} label={{ ...xTitle("System quantity (qty, log scale)"), offset: -10 }} />
                <YAxis type="number" dataKey="y" name="Counted" scale="log" domain={[scatter.lo, scatter.hi]} ticks={scatter.ticks} allowDataOverflow tick={axis} tickLine={false} axisLine={false} width={68} label={yTitle("Counted quantity (qty, log scale)")} tickFormatter={(v) => qtyTick(Number(v))} />
                <ZAxis range={[28, 28]} />
                <ReferenceLine segment={[{ x: scatter.lo, y: scatter.lo }, { x: scatter.hi, y: scatter.hi }]} stroke="var(--foreground)" strokeOpacity={0.4} strokeDasharray="4 4" />
                <Tooltip
                  cursor={{ strokeDasharray: "3 3" }}
                  content={(p) => {
                    const { active, payload } = p as unknown as { active?: boolean; payload?: { payload: { x: number; y: number; a?: Anomaly } }[] };
                    const d = active && payload?.[0]?.payload;
                    if (!d) return null;
                    return (
                      <div style={box} className="min-w-48 px-3 py-2.5 shadow-sm">
                        {d.a ? (
                          <>
                            <p className="font-semibold">{d.a.item}</p>
                            <p className="mb-1 text-muted-foreground">{d.a.outlet} · {formatDate(d.a.iso)}</p>
                          </>
                        ) : (
                          <p className="mb-1 font-semibold">Other count</p>
                        )}
                        <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">System</span><b className="font-semibold">{qty(d.x)}</b></p>
                        <p className="flex justify-between gap-6 tabular-nums"><span className="text-muted-foreground">Counted</span><b className="font-semibold">{qty(d.y)}</b></p>
                        {d.a ? <p className="mt-1.5 text-primary">Click to see this item over time</p> : null}
                      </div>
                    );
                  }}
                />
                <Scatter data={scatter.normal} fill="var(--muted-foreground)" fillOpacity={0.35} isAnimationActive={false} />
                <Scatter data={scatter.flagged} fill="var(--primary)" fillOpacity={0.9} cursor="pointer" isAnimationActive={false} onClick={(d: unknown) => setPick((((d as { payload?: { a: Anomaly } }).payload ?? d) as { a: Anomaly }).a)} />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-muted-foreground">Counts of zero cannot be drawn on a log scale, so they are not in this chart. They are in the table below.</p>
          <Legend items={[{ kind: "dot", label: "Flagged count" }, { kind: "short", label: "Other counts" }, { kind: "typical", label: "Counted equals system" }]} />
        </div>

        <div className="flex min-w-0 flex-col gap-3 p-6">
          {pick ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">
                    {pick.item}, {pick.outlet}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Flagged on {formatDate(pick.iso)}: {pick.reasons.map(reasonLabel).join("; ")}.
                  </p>
                </div>
                <Button variant="ghost" size="sm" className="shrink-0 text-muted-foreground" onClick={() => setPick(null)}>
                  Close
                </Button>
              </div>
              <ItemTimeline pick={pick} />
            </>
          ) : (
            <div className="px-2 py-14 text-center">
              <h2 className="text-base font-semibold">One item over time</h2>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Click a red dot or a row of the table to see what the system held and what was counted for that item around the day it was flagged.</p>
            </div>
          )}
        </div>
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h2 className="text-base font-semibold">All flagged counts</h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              Click an item to see it over time.
            </p>
          </div>
          {chips.length || tNarrowed ? (
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => { reset(); clearTable(); }}>
              Clear filters
            </Button>
          ) : null}
        </div>
        <div role="search" aria-label="Filter the flagged counts" className="flex flex-wrap items-center gap-2 border-y px-4 py-3">
          <FilterSearch value={tq} onChange={setTq} placeholder="Search this table" />
          <FilterSelect boxed label="Outlet" value={tOutlet} onChange={setTOutlet} options={tOutletOptions} />
          <FilterSelect boxed label="Unit" value={tUom} onChange={setTUom} options={tUomOptions} />
          <FilterSelect boxed label="Rule" value={tRule} onChange={setTRule} options={tRuleOptions} />
          <FilterSelect boxed label="Direction" value={tDir} onChange={setTDir} options={DIR_OPTIONS} />
          <p role="status" aria-live="polite" className="ml-auto text-xs text-muted-foreground tabular-nums">
            {tNarrowed ? `${tableRows.length} of ${focus.length} counts` : `${focus.length} counts`}
          </p>
        </div>
        <div className="overflow-x-auto px-2 pb-2">
          <Table className="min-w-[980px]">
            <TableHeader>
              <TableRow>
                <SortHead label="Day" sortKey="day" sort={tv.sort} onSort={tv.toggleSort} className="text-left" />
                <SortHead label="Outlet" sortKey="outlet" sort={tv.sort} onSort={tv.toggleSort} className="text-left" />
                <SortHead label="Item" sortKey="item" sort={tv.sort} onSort={tv.toggleSort} className="text-left" />
                <SortHead label="Unit" sortKey="uom" sort={tv.sort} onSort={tv.toggleSort} className="text-left" />
                <SortHead label="System" sortKey="sys" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                <SortHead label="Counted" sortKey="phys" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                <SortHead label="Difference" sortKey="rm" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                <TableCell className="text-left text-xs font-medium text-muted-foreground">Why flagged</TableCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tv.rows.map((a) => (
                <TableRow key={anomalyKey(a)} className={cn(pick && anomalyKey(pick) === anomalyKey(a) && "bg-muted")}>
                  <TableCell className="pl-3 tabular-nums">{formatDate(a.iso)}</TableCell>
                  <TableCell className="font-medium">{a.outlet}</TableCell>
                  <TableCell>
                    <button type="button" onClick={() => setPick(a)} className="rounded text-left font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                      {a.item}
                    </button>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{a.uom || "–"}</TableCell>
                  <TableCell className="text-right tabular-nums">{qty(a.sys)}</TableCell>
                  <TableCell className="text-right tabular-nums">{qty(a.phys)}</TableCell>
                  <TableCell className={cn("text-right font-semibold tabular-nums", a.rm < 0 ? "text-danger" : "text-success")}>{signed(a.rm)}</TableCell>
                  <TableCell className="min-w-56 text-xs text-muted-foreground">
                    <ul className="flex flex-col gap-0.5">
                      {a.reasons.map((r) => (
                        <li key={r}>{reasonLabel(r)}</li>
                      ))}
                    </ul>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!tableRows.length ? (
            <div className="px-4 py-12 text-center">
              <p className="font-semibold">No flagged counts match these filters</p>
              <Button variant="outline" className="mt-4" onClick={() => { reset(); clearTable(); }}>
                Clear filters
              </Button>
            </div>
          ) : null}
        </div>
        <TablePagination view={tv} noun="counts" note="Difference is what the count found against what the system expects, valued at cost. Short is red and over is green." />
      </Card>
    </>
  );
}
