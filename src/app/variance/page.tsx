"use client";

import { Legend } from "@/components/chart-kit";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { LoadRing } from "@/components/load-ring";
import { PageSkeleton } from "@/components/page-skeleton";
import { useAppliedSpan } from "@/hooks/use-applied-span";
import { useData } from "@/components/data-provider";
import { DateRangeFilter } from "@/components/date-range-filter";
import type { DatePreset } from "@/components/date-range-filter";
import { fmtDelta } from "@/components/drill-chart";
import { FilterSelect } from "@/components/filter-select";
import { Kpis } from "@/components/kpi-strip";
import { AnomalyExplorer } from "@/components/anomaly-explorer";
import { AnomalyNote } from "@/components/anomaly-note";
import { OutletCoverage } from "@/components/outlet-coverage";
import { PageHeader } from "@/components/page-header";
import { Chip, FilterBar, FilterSearch } from "@/components/sales-ui";
import { SortHead, TablePagination } from "@/components/table-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DayTrend, ShortBars } from "@/components/variance-charts";
import type { DayPoint, ShortRow } from "@/components/variance-charts";
import { useTableView } from "@/hooks/use-table-view";
import { signTone } from "@/lib/calc";
import { dayBars } from "@/lib/anomaly";
import { dayRows } from "@/lib/checks";
import { coverageOf } from "@/lib/coverage";
import { WAITING_OUTLETS } from "@/lib/hq-outlets";
import { NO_SPAN, datePresets, dowText, fromIso, inFilter, isOpen, spanText, toIso, todaySpan } from "@/lib/date-span";
import { addDaysIso, todayIso } from "@/lib/today";
import type { DateSpan, Dow } from "@/lib/date-span";
import { REGION_LABEL, outletLocations } from "@/lib/outlet-locations";
import type { Region } from "@/lib/outlet-locations";
import { buildRealGrid } from "@/lib/variance-real";
import { anomaliesOf, anomalyKey } from "@/lib/anomaly-lines";
import { REASONS } from "@/lib/anomaly-detect";
import type { Reason } from "@/lib/anomaly-detect";
import type { RCell, RealGrid } from "@/lib/variance-real";
import { CRIT_RM, PATTERN_LABEL, SHORT_RM } from "@/lib/variance-mock";
import type { Pattern } from "@/lib/variance-mock";
import { cn } from "@/lib/utils";

const rm = (v: number) => `RM ${Math.round(v).toLocaleString("en")}`;
const signed = (v: number) => `${v < 0 ? "−" : ""}${rm(Math.abs(v))}`;
const cap = (s: string) => (s ? s[0] + s.slice(1).toLowerCase() : s);

type TPat = "all" | Pattern;
type TSize = "all" | "crit";
const T_PAT: { value: TPat; label: string }[] = [
  { value: "all", label: "Any" },
  { value: "repeat", label: "Repeated" },
  { value: "some", label: "Occasional" },
  { value: "clear", label: "Clear" },
];
const T_SIZE: { value: TSize; label: string }[] = [
  { value: "all", label: "Any" },
  { value: "crit", label: `A day ${rm(CRIT_RM)} or more short` },
];
const PAT_RANK: Record<Pattern, number> = { repeat: 0, some: 1, clear: 2 };

// The same number of days, ending the day before the span starts. Null when the dates are not a closed range.
function previousSpan(s: DateSpan): DateSpan | null {
  if (!s.from || !s.to) return null;
  const a = fromIso(s.from);
  const n = Math.round((fromIso(s.to).getTime() - a.getTime()) / 86_400_000) + 1;
  const to = new Date(a.getFullYear(), a.getMonth(), a.getDate() - 1);
  const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - (n - 1));
  return { from: toIso(from), to: toIso(to) };
}

function PatternMark({ p }: { p: Pattern }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {p === "repeat" ? <i aria-hidden className="size-2 rounded-full bg-danger" /> : p === "some" ? <i aria-hidden className="size-2 rounded-full bg-warning" /> : <i aria-hidden className="size-2" />}
      <span className={p === "clear" ? "text-muted-foreground" : undefined}>{PATTERN_LABEL[p]}</span>
    </span>
  );
}

export default function FoodVariance() {
  const { store, grnDocs, bounds, ensureRange, ensureSummary, daySummary, load } = useData();
  // `want` is the dates picked; `span` is the dates drawn, which change once the days of those dates have arrived (see hooks/use-applied-span.ts).
  const [want, setSpan] = useState<DateSpan>(todaySpan);
  // The days of the dates, of the dates before them (for the change) and two weeks either side, so a count that is undone by another just outside the dates is still found.
  // The short day summary is read too: the coverage table needs each outlet's last stock count, which may be outside the dates.
  const loadSpan = useCallback(
    async (w: DateSpan) => {
      const before = previousSpan(w);
      const from = before ? before.from : w.from;
      await Promise.all([ensureSummary(), ensureRange({ from: from ? addDaysIso(from, -14) : "", to: w.to ? addDaysIso(w.to, 14) : "" })]);
    },
    [ensureRange, ensureSummary],
  );
  const { span, ready, busy } = useAppliedSpan(want, loadSpan);
  const [dow, setDow] = useState<Dow>("all");
  const [region, setRegion] = useState<"all" | Region>("all");
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  // Selecting an outlet (by its key) or an item (by its code) filters the rest of the page, in either order.
  const [selO, setSelO] = useState<string | null>(null);
  const [selI, setSelI] = useState<string | null>(null);
  const [tq, setTq] = useState("");
  const [tpat, setTpat] = useState<TPat>("all");
  const [tsize, setTsize] = useState<TSize>("all");

  const prevSpan = useMemo(() => previousSpan(span), [span]);

  const rows = useMemo(() => dayRows(store, grnDocs), [store, grnDocs]);
  // Counts that look like data entry mistakes are flagged. They always stay in the data and in every figure; nothing is hidden or removed.
  const anomalies = useMemo(() => anomaliesOf(store), [store]);
  const flagged = useMemo(() => anomalies.filter((a) => inFilter(a.iso, span, dow)), [anomalies, span, dow]);
  const allKeys = useMemo(() => new Set(anomalies.map(anomalyKey)), [anomalies]);
  const grid = useMemo(() => buildRealGrid(rows, store, span, dow), [rows, store, span, dow]);
  const prevGrid = useMemo(() => (prevSpan ? buildRealGrid(rows, store, prevSpan, dow) : null), [rows, store, prevSpan, dow]);
  // The chart only draws the flagged counts apart from the others. The figures above always include all of them.
  const chartGrid = useMemo(() => buildRealGrid(rows, store, span, dow, allKeys), [rows, store, span, dow, allKeys]);
  const anomalyBars = useMemo(() => dayBars(chartGrid.days.map((d) => d.iso), chartGrid.cells.map((c) => c.vals), flagged), [chartGrid, flagged]);
  const flaggedStats = useMemo(() => {
    const byReason = Object.fromEntries(REASONS.map((r) => [r, 0])) as Record<Reason, number>;
    let short = 0, over = 0;
    for (const a of flagged) {
      if (a.rm < 0) short -= a.rm;
      else over += a.rm;
      for (const r of a.reasons) byReason[r]++;
    }
    return { short, over, byReason };
  }, [flagged]);

  const needle = q.trim().toLowerCase();
  const keepCell = (g: RealGrid, c: RCell) => {
    const o = g.outlets[c.o];
    const it = g.items[c.i];
    return (region === "all" || o.region === region) && (cat === "all" || it.cat === cat) && (!needle || `${o.name} ${o.area} ${it.name} ${it.code}`.toLowerCase().includes(needle));
  };
  const inSel = (g: RealGrid, c: RCell) => (selO === null || g.outlets[c.o].ok === selO) && (selI === null || g.items[c.i].code === selI);
  const base = useMemo(() => grid.cells.filter((c) => keepCell(grid, c)), [grid, region, cat, needle]); // eslint-disable-line react-hooks/exhaustive-deps
  const focus = useMemo(() => base.filter((c) => inSel(grid, c)), [base, grid, selO, selI]); // eslint-disable-line react-hooks/exhaustive-deps
  // All 46 HQ outlets, whether or not they have a stock count in these dates. The region and search above narrow the list too.
  // Every saved day counts here (each outlet's last stock count may be outside the dates), so it is read from the short day summary when that is complete,
  // and from the loaded days otherwise.
  const coverageRows = useMemo(() => (daySummary.status === "ready" ? daySummary.rows.map((r) => ({ ok: r.outlet_key, iso: r.date_iso, counted: r.counted })) : rows.map((r) => ({ ok: r.ok, iso: r.iso, counted: r.counted }))), [daySummary, rows]);
  const coverage = useMemo(() => {
    const list = coverageOf(outletLocations, coverageRows, { inSpan: (iso) => inFilter(iso, span, dow), waiting: WAITING_OUTLETS });
    return list.filter((c) => (region === "all" || c.region === region) && (!needle || `${c.name} ${c.area}`.toLowerCase().includes(needle)));
  }, [coverageRows, span, dow, region, needle]);
  const prevShort = useMemo(() => (prevGrid ? prevGrid.cells.filter((c) => keepCell(prevGrid, c) && inSel(prevGrid, c)).reduce((s, c) => s + c.short, 0) : 0), [prevGrid, region, cat, needle, selO, selI]); // eslint-disable-line react-hooks/exhaustive-deps

  const selOi = selO === null ? -1 : grid.outlets.findIndex((o) => o.ok === selO);
  const selIi = selI === null ? -1 : grid.items.findIndex((it) => it.code === selI);
  const selOName = selOi >= 0 ? grid.outlets[selOi].name : selO;
  const selIName = selIi >= 0 ? grid.items[selIi].name : selI;

  const sum = (cs: RCell[], f: (c: RCell) => number) => cs.reduce((s, c) => s + f(c), 0);
  const net = sum(focus, (c) => c.net);
  const short = sum(focus, (c) => c.short);
  const repeat = focus.filter((c) => c.pattern === "repeat").length;
  const os = [...new Set(focus.map((c) => c.o))];
  // Food cost comes from the days that have both the sales file and the stock movement file.
  const fcSales = os.reduce((s, o) => s + grid.fc.sales[o], 0);
  const fcActual = os.reduce((s, o) => s + grid.fc.actual[o], 0);
  const fcIdeal = os.reduce((s, o) => s + grid.fc.ideal[o], 0);
  const hasFc = fcSales > 0;
  const actualFc = hasFc ? (fcActual / fcSales) * 100 : 0;
  const points = hasFc ? ((fcActual - fcIdeal) / fcSales) * 100 : 0;
  const shortDelta = prevShort ? short / prevShort - 1 : null;
  const periodLabel = isOpen(span) ? "all loaded days" : spanText(span);
  const prevLabel = prevSpan ? spanText(prevSpan) : "";

  // The outlets, worst first, for the items chosen. The item chosen is not applied to the outlet chart's own bars.
  const outletRows: ShortRow[] = useMemo(() => {
    const m = new Map<number, { short: number; net: number; repeat: number; ds: number; days: number }>();
    for (const c of base.filter((x) => selI === null || grid.items[x.i].code === selI)) {
      const e = m.get(c.o) ?? { short: 0, net: 0, repeat: 0, ds: 0, days: 0 };
      e.short += c.short;
      e.net += c.net;
      e.repeat += c.pattern === "repeat" ? 1 : 0;
      e.ds += c.daysShort;
      e.days += c.days;
      m.set(c.o, e);
    }
    const all = [...m.entries()].sort((a, b) => b[1].short - a[1].short);
    const top = all.slice(0, 10);
    if (selOi >= 0 && !top.some(([o]) => o === selOi)) {
      const e = all.find(([o]) => o === selOi);
      if (e) top.push(e);
    }
    return top.map(([o, e]) => ({ key: grid.outlets[o].ok, name: grid.outlets[o].name, sub: grid.outlets[o].area, value: e.short, text: rm(e.short), selected: selOi === o, tip: [["Short", rm(e.short)], ["Net of what was over", signed(e.net)], ["Repeated shortages", String(e.repeat)], ["Item-days short", `${e.ds} of ${e.days}`]] }));
  }, [base, grid, selI, selOi]);

  // The items, worst first, for the outlet chosen, with how much of the total each one makes up.
  const itemRows: ShortRow[] = useMemo(() => {
    const m = new Map<number, { short: number; net: number; outlets: number; ds: number; days: number }>();
    for (const c of base.filter((x) => selO === null || grid.outlets[x.o].ok === selO)) {
      const e = m.get(c.i) ?? { short: 0, net: 0, outlets: 0, ds: 0, days: 0 };
      e.short += c.short;
      e.net += c.net;
      e.outlets += c.daysShort > 0 ? 1 : 0;
      e.ds += c.daysShort;
      e.days += c.days;
      m.set(c.i, e);
    }
    const all = [...m.entries()].sort((a, b) => b[1].short - a[1].short);
    const total = all.reduce((s, [, e]) => s + e.short, 0) || 1;
    let cum = 0;
    const top = all.slice(0, 12).map((x) => {
      cum += x[1].short;
      return { x, cum };
    });
    if (selIi >= 0 && !top.some(({ x }) => x[0] === selIi)) {
      const x = all.find((y) => y[0] === selIi);
      if (x) top.push({ x, cum: 0 });
    }
    return top.map(({ x: [i, e], cum: c }) => {
      const it = grid.items[i];
      return { key: it.code, name: it.name, sub: `${it.code} · ${cap(it.cat)}`, value: e.short, text: `${rm(e.short)}${c ? ` · ${Math.round((c / total) * 100)}%` : ""}`, selected: selIi === i, tip: [["Short", rm(e.short)], ["Share of all shortage", `${Math.round((e.short / total) * 100)}%`], ["Outlets short on it", String(e.outlets)], ["Item-days short", `${e.ds} of ${e.days}`]] as [string, string][] };
    });
  }, [base, grid, selO, selIi]);
  const topShare = useMemo(() => {
    const t = itemRows.reduce((s, r) => s + r.value, 0);
    const all = base.filter((x) => selO === null || grid.outlets[x.o].ok === selO).reduce((s, c) => s + c.short, 0) || 1;
    return Math.round((t / all) * 100);
  }, [itemRows, base, grid, selO]);

  // Day by day for what is chosen.
  const trend: DayPoint[] = useMemo(() => {
    return grid.days.map((day, k) => {
      let s = 0, n = 0;
      const shortOf = new Map<number, number>(); // what each outlet was short that day
      for (const c of focus) {
        const v = c.vals[k];
        if (v === null) continue;
        n += v;
        shortOf.set(c.o, shortOf.get(c.o) ?? 0);
        if (v < 0) {
          s -= v;
          shortOf.set(c.o, (shortOf.get(c.o) ?? 0) - v);
        }
      }
      // The share of sales only weighs an outlet's shortage against that outlet's own sales, and only where the sales file is loaded for the day.
      // Dividing every outlet's shortage by the sales of the few that have a file would overstate it many times.
      let withSales = 0, salesOfThose = 0;
      for (const [o, sh] of shortOf) {
        const sales = grid.daySales[o][k];
        if (sales > 0) {
          withSales += sh;
          salesOfThose += sales;
        }
      }
      return { label: day.label, sub: day.sub, short: s, net: n, pct: salesOfThose ? (withSales / salesOfThose) * 100 : null };
    });
  }, [focus, grid]);

  // Are the numbers fit to trust? Days without a stock count give no variance at all, and days without a POS deduction give a less reliable one.
  const trust = useMemo(() => {
    const list = grid.trust.filter((t, o) => (region === "all" || grid.outlets[o].region === region) && (!needle || `${t.name} ${t.area}`.toLowerCase().includes(needle) || grid.items.some((it) => it.name.toLowerCase().includes(needle))));
    const days = list.reduce((s, t) => s + t.days, 0);
    const complete = list.reduce((s, t) => s + t.complete, 0);
    const gaps = list.filter((t) => t.complete < t.days);
    return { rows: [...gaps].sort((a, b) => a.complete / a.days - b.complete / b.days).slice(0, 6), pct: days ? Math.round((complete / days) * 100) : 100, gaps: gaps.length, n: list.length };
  }, [grid, region, needle]);

  // The table narrows its own rows, on top of the filters at the head of the page.
  const tNarrowed = !!tq || tpat !== "all" || tsize !== "all";
  const clearTable = () => {
    setTq("");
    setTpat("all");
    setTsize("all");
  };
  const tableRows = useMemo(() => {
    const t = tq.trim().toLowerCase();
    return focus
      .filter((c) => {
        const it = grid.items[c.i];
        return (tpat === "all" || c.pattern === tpat) && (tsize === "all" || c.vals.some((v) => v !== null && v <= -CRIT_RM)) && (!t || `${grid.outlets[c.o].name} ${it.name} ${it.code}`.toLowerCase().includes(t));
      })
      .sort((a, b) => a.net - b.net);
  }, [focus, grid, tq, tpat, tsize]);
  const tv = useTableView(tableRows, {
    pageSize: 10,
    resetKey: `${span.from}|${span.to}|${dow}|${region}|${cat}|${q}|${selO}|${selI}|${tq}|${tpat}|${tsize}`,
    sorts: { item: (c) => grid.items[c.i].name, outlet: (c) => grid.outlets[c.o].name, days: (c) => c.daysShort / c.days, net: (c) => c.net, last: (c) => c.last?.varq ?? 0, pattern: (c) => PAT_RANK[c.pattern] },
  });

  const reset = () => {
    setSpan(NO_SPAN);
    setDow("all");
    setRegion("all");
    setCat("all");
    setQ("");
    setSelO(null);
    setSelI(null);
  };
  const pickO = (k: string) => setSelO((s) => (s === k ? null : k));
  const pickI = (k: string) => setSelI((s) => (s === k ? null : k));
  const pair = selO !== null && selI !== null && focus.length === 1 ? focus[0] : null;
  const scope = selOName ?? (region === "all" ? "all outlets" : REGION_LABEL[region]);

  // The calendar reaches every saved day, not only the ones loaded so far.
  const dates = rows.map((r) => r.iso).filter(Boolean).sort();
  const min = bounds ? fromIso(bounds.min) : dates.length ? fromIso(dates[0]) : new Date(2026, 0, 1);
  const max = fromIso(todayIso()); // the calendar runs up to today, even before today's files are uploaded
  const presets: DatePreset[] = datePresets();
  const catOptions = [{ value: "all", label: "All" }, ...[...new Set(grid.items.map((it) => it.cat))].sort().map((c) => ({ value: c, label: cap(c) }))];

  // The first time, wait for the days of the dates, so nothing is drawn from half the days.
  if (!ready) return <PageSkeleton load={load} />;

  const header = (
    <>
      <PageHeader title="Food variance" subtitle={<span className="text-base">What the count found against what the system expects, across the outlets. Click an outlet or an item to look at it.</span>} />
    </>
  );

  const filters = (
    <FilterBar
      active={[
        ...(selO !== null ? [{ key: "so", label: `Outlet: ${selOName}`, onClear: () => setSelO(null) }] : []),
        ...(selI !== null ? [{ key: "si", label: `Item: ${selIName}`, onClear: () => setSelI(null) }] : []),
        ...(!isOpen(want) ? [{ key: "span", label: `Days: ${spanText(want)}`, onClear: () => setSpan(NO_SPAN) }] : []),
        ...(dow !== "all" ? [{ key: "dow", label: dowText(dow), onClear: () => setDow("all") }] : []),
        ...(region !== "all" ? [{ key: "region", label: `Region: ${REGION_LABEL[region]}`, onClear: () => setRegion("all") }] : []),
        ...(cat !== "all" ? [{ key: "cat", label: `Category: ${cap(cat)}`, onClear: () => setCat("all") }] : []),
        ...(q ? [{ key: "q", label: `Search: “${q}”`, onClear: () => setQ("") }] : []),
      ]}
      onClearAll={reset}
      summary={`${scope} · ${periodLabel} · ${focus.length} outlet and item pairs counted`}
    >
      <FilterSearch value={q} onChange={setQ} placeholder="Search outlets or items" />
      <DateRangeFilter label="Days" value={want} onChange={setSpan} min={min} max={max} dow={dow} onDowChange={setDow} presets={presets} />
      {busy ? (
        <span role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-muted-foreground">
          <LoadRing value={null} size={16} />
          Loading the days for these dates…
        </span>
      ) : null}
      <FilterSelect boxed label="Region" value={region} onChange={(v) => setRegion(v as "all" | Region)} options={[{ value: "all", label: "All regions" }, ...(Object.keys(REGION_LABEL) as Region[]).map((r) => ({ value: r, label: REGION_LABEL[r] }))]} />
      <FilterSelect boxed label="Category" value={cat} onChange={setCat} options={catOptions} />
    </FilterBar>
  );

  if (!grid.cells.length) {
    return (
      <>
        {header}
        {filters}
        <Card className="gap-0 p-0 shadow-sm">
          <div className="px-4 py-12 text-center">
            <p className="font-semibold">No stock count loaded for these dates</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
              {rows.length ? `${rows.length} outlet days are loaded, but none of them has a Stock Count file in these dates.` : "Nothing is loaded yet."} Upload the Stock Count files on the Upload page to see the variance.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button nativeButton={false} render={<Link href="/upload" />}>Go to Upload</Button>
              {!isOpen(span) || region !== "all" || cat !== "all" || q ? (
                <Button variant="outline" onClick={reset}>Clear filters</Button>
              ) : null}
            </div>
          </div>
        </Card>
        <OutletCoverage rows={coverage} periodLabel={isOpen(span) ? "all loaded days" : spanText(span)} />
      </>
    );
  }

  return (
    <>
      {header}
      {filters}

      <section aria-label="Summary">
        <Kpis
          label="Food variance summary"
          columns={4}
          stacked
          kpis={[
            { key: "short", count: rm(short), label: `short${shortDelta !== null ? ` · ${fmtDelta(shortDelta)} vs ${prevLabel}` : ""}`, note: `How it is worked out: for each counted day, each item the count found under what the system expects is valued at its cost, and every one of those gaps is added up over ${periodLabel}, ${scope}. Stock that stays missing is counted again on every day it is counted, so over many days this is much more than what was really lost. Net variance is the closer figure.` },
            { key: "net", count: signed(net), label: "net variance · after what was over", note: "Short less over. This is what the stock is really down by.", sign: net },
            { key: "repeat", count: String(repeat), label: `repeated shortages · of ${focus.length} pairs`, note: `An outlet and item that was short by ${rm(SHORT_RM)} or more on at least 3 days and on at least 40% of the days counted. One bad count is likely a mistake, many are likely a loss.`, tone: repeat ? "danger" : undefined },
            hasFc
              ? { key: "fc", count: `${actualFc.toFixed(1)}%`, label: `food cost · ${points.toFixed(1)} points above ideal`, note: "Food cost as a share of sales, and how many points of it the shortage explains (food items only). Counted from the days that have both the sales file and the stock movement file.", tone: points > 3 ? "danger" : points > 1.5 ? "warning" : undefined }
              : { key: "fc", count: "n/a", label: "food cost · needs sales and movement", note: "Food cost needs the sales file and the stock movement file for the same days. Upload them on the Upload page to see it." },
          ]}
        />
      </section>

      {flagged.length > 0 ? (
        <Card className="gap-0 p-0 shadow-sm">
          <section aria-label="Flagged counts" className="grid lg:grid-cols-12">
            <div className="border-b p-6 lg:col-span-4 lg:border-r lg:border-b-0">
              <AnomalyNote count={flagged.length} short={flaggedStats.short} over={flaggedStats.over} byReason={flaggedStats.byReason} href="/variance/anomalies" />
            </div>
            <div className="min-w-0 p-6 lg:col-span-8">
              <AnomalyExplorer bars={anomalyBars} lines={flagged} periodLabel={periodLabel} />
            </div>
          </section>
        </Card>
      ) : null}

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="Outlets and items" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-6 lg:border-r lg:border-b-0">
            <div>
              <h2 className="text-base font-semibold">Short, by outlet</h2>
              <p className="text-xs text-muted-foreground">{selI !== null ? `Only ${selIName}. ` : ""}The ten outlets that were short the most. Click one to look at it.</p>
            </div>
            <ShortBars rows={outletRows} hasSelection={selO !== null} onPick={pickO} noun="outlet" label={`Value short by outlet. Largest is ${outletRows[0]?.name ?? "none"}.`} />
            <Legend items={[{ color: "var(--primary)", label: "Short (RM)" }]} />
          </div>
          <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-6">
            <div>
              <h2 className="text-base font-semibold">Short, by item</h2>
              <p className="text-xs text-muted-foreground">{selO !== null ? `Only ${selOName}. ` : ""}The items that were short the most, with their running share of all the shortage. These {Math.min(itemRows.length, 12)} make up {topShare}%.</p>
            </div>
            <ShortBars rows={itemRows} hasSelection={selI !== null} onPick={pickI} noun="item" label={`Value short by item. Largest is ${itemRows[0]?.name ?? "none"}.`} />
            <Legend items={[{ color: "var(--primary)", label: "Short (RM)" }]} />
          </div>
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="Trend and trust" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-7 lg:border-r lg:border-b-0">
            <div>
              <h2 className="text-base font-semibold">{pair ? `${grid.items[pair.i].name} at ${grid.outlets[pair.o].name}` : "Short, day by day"}</h2>
              <p className="text-xs text-muted-foreground">
                {pair
                  ? `Short on ${pair.daysShort} of ${pair.days} days counted. Last count: expected ${pair.last?.sys} ${grid.items[pair.i].uom}, counted ${pair.last?.phys} ${grid.items[pair.i].uom}.`
                  : `${scope[0].toUpperCase() + scope.slice(1)}${selI !== null ? `, ${selIName}` : ""}. Columns are what was short. The line is the shortage as a share of sales, worked out only for outlets that have the sales file for that day, so it has gaps.`}
              </p>
            </div>
            <DayTrend data={trend} label="What was short each day, with its share of the day's sales as a line." />
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-primary/85" /> Short, in ringgit</span>
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block h-0.5 w-4 rounded bg-foreground" /> Share of sales</span>
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-5">
            <div>
              <h2 className="text-base font-semibold">Can the numbers be trusted?</h2>
              <p className="text-xs text-muted-foreground">
                <b className="font-semibold text-foreground tabular-nums">{trust.pct}%</b> of outlet days have the stock count and the POS deduction. A day with no count gives no variance. A day with no deduction gives a less reliable one.
              </p>
            </div>
            {trust.rows.length ? (
              <ul className="flex flex-col gap-2">
                {trust.rows.map((t) => (
                  <li key={t.name} className="flex items-start justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <span className="block font-medium">{t.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {[t.noCount ? `no count ${t.noCount}` : "", t.noDed ? `no POS deduction ${t.noDed}` : ""].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <b className="font-semibold">{t.complete} of {t.days}</b>
                      <span className="block text-xs text-muted-foreground">days complete</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-6 text-sm text-muted-foreground">Every outlet day has both checks.</p>
            )}
            <p className="text-xs text-muted-foreground">{trust.gaps} of {trust.n} outlets have at least one gap. Showing the 6 with the most.</p>
          </div>
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <div className="px-4 pt-4">
          <h2 className="text-base font-semibold">Where it is short</h2>
          <p className="text-xs text-muted-foreground">One row for each outlet and item. Click an item or an outlet to look at it in the charts above.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
          <FilterSearch value={tq} onChange={setTq} placeholder="Search this table" />
          <FilterSelect boxed label="Pattern" value={tpat} onChange={setTpat} options={T_PAT} />
          <FilterSelect boxed label="Size" value={tsize} onChange={setTsize} options={T_SIZE} />
        </div>
        {tNarrowed ? (
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
            {tq ? <Chip label={`Search: “${tq}”`} onClear={() => setTq("")} /> : null}
            {tpat !== "all" ? <Chip label={`Pattern: ${T_PAT.find((o) => o.value === tpat)!.label}`} onClear={() => setTpat("all")} /> : null}
            {tsize !== "all" ? <Chip label={`Size: a day ${rm(CRIT_RM)} or more short`} onClear={() => setTsize("all")} /> : null}
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearTable}>Clear all</Button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-4 py-3">
          <p aria-live="polite" className="text-sm">
            <b className="text-base font-semibold tabular-nums">{tableRows.length} {tableRows.length === 1 ? "pair" : "pairs"}</b>
            <span className="text-muted-foreground tabular-nums"> · net {signed(sum(tableRows, (c) => c.net))}</span>
            {tq ? <span className="text-muted-foreground"> · in this table matching “{tq.trim()}”</span> : null}
          </p>
          {tNarrowed ? <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearTable}>Clear filters</Button> : null}
        </div>
        <div className="overflow-x-auto px-2 pb-2">
          <Table className="min-w-[820px]">
            <TableHeader>
              <TableRow>
                <SortHead label="Item" sortKey="item" sort={tv.sort} onSort={tv.toggleSort} className="text-left" />
                <SortHead label="Outlet" sortKey="outlet" sort={tv.sort} onSort={tv.toggleSort} className="text-left" />
                <SortHead label="Days short" sortKey="days" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                <SortHead label="Net variance" sortKey="net" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                <SortHead label="Last count" sortKey="last" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                <SortHead label="Pattern" sortKey="pattern" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {tv.rows.map((c) => {
                const it = grid.items[c.i];
                const o = grid.outlets[c.o];
                return (
                  <TableRow key={`${o.ok}-${it.code}`}>
                    <TableCell className="pl-3">
                      <button type="button" onClick={() => setSelI(it.code)} aria-label={`Look at ${it.name}`} className={cn("rounded text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", selI === it.code && "text-primary")}>
                        {it.name}
                      </button>
                      <span className="block text-xs text-muted-foreground">{it.code} · {cap(it.cat)}</span>
                    </TableCell>
                    <TableCell>
                      <button type="button" onClick={() => setSelO(o.ok)} aria-label={`Look at ${o.name}`} className={cn("rounded text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", selO === o.ok && "font-medium text-primary")}>
                        {o.name}
                      </button>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{c.daysShort} of {c.days}</TableCell>
                    <TableCell className={cn("text-right font-semibold tabular-nums", signTone(c.net))}>{signed(c.net)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.last ? (
                        <>
                          {c.last.phys} {it.uom}
                          <span className="block text-xs text-muted-foreground">expected {c.last.sys}</span>
                        </>
                      ) : (
                        "–"
                      )}
                    </TableCell>
                    <TableCell className="pr-3 text-right"><PatternMark p={c.pattern} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {!tableRows.length ? (
            <div className="px-4 py-12 text-center">
              <p className="font-semibold">No pairs match these filters</p>
              <Button variant="outline" className="mt-4" onClick={tNarrowed ? clearTable : reset}>Clear filters</Button>
            </div>
          ) : null}
        </div>
        <TablePagination view={tv} noun="pairs" note={`Short is a day ${rm(SHORT_RM)} or more under what the system expects. Repeated is short on at least 3 days and at least 40% of the days counted.`} />
      </Card>

      <OutletCoverage rows={coverage} periodLabel={periodLabel} />

      <Card className="gap-1 p-6 shadow-sm">
        <h2 className="text-base font-semibold">Why it happened</h2>
        <p className="text-sm text-muted-foreground">
          Planned. The reason for a shortage (wastage, a transfer, a counting mistake, a loss) and who is looking into it are not recorded yet. They need to be saved with the count.
        </p>
      </Card>
    </>
  );
}
