"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { LoadRing } from "@/components/load-ring";
import { PageSkeleton } from "@/components/page-skeleton";
import { useAppliedSpan } from "@/hooks/use-applied-span";
import { useData } from "@/components/data-provider";
import { DateRangeFilter, type DatePreset } from "@/components/date-range-filter";
import { FilterSelect } from "@/components/filter-select";
import { Kpis } from "@/components/kpi-strip";
import { OutletCharts } from "@/components/outlet-charts";
import { OutletMap } from "@/components/outlet-map";
import { OutletSheet, OutletState } from "@/components/outlet-sheet";
import type { MapPin } from "@/lib/outlet-pins";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSearch } from "@/components/sales-ui";
import { SortHead, TablePagination } from "@/components/table-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableView } from "@/hooks/use-table-view";
import { RM, fmtD, signTone, toIsoDate } from "@/lib/calc";
import { REGION_LABEL } from "@/lib/outlet-locations";
import { outletPerf } from "@/lib/outlet-perf";
import { outletRows, type OutletRow, type OutletStatus } from "@/lib/outlets";
import { datePresets, dowText, fromIso, spanText, type DateSpan, type Dow } from "@/lib/date-span";
import { addDaysIso, todayIso } from "@/lib/today";
import { cn } from "@/lib/utils";

const ST_LABEL: Record<string, string> = { all: "All", crit: "Critical", warn: "Short", good: "On target", none: "No data yet" };
const ST_RANK: Record<OutletStatus, number> = { crit: 0, warn: 1, good: 2, none: 3 };

export default function Outlets() {
  const { store, daysByOutlet, bounds, ensureRange, ensureLatest, load } = useData();
  // Until a date is chosen, the 30 days that end on the newest saved day. `span` is what the person picked, `wantSp` the dates that means, and `sp` the dates
  // drawn: they change to `wantSp` once the days of those dates have arrived (hooks/use-applied-span.ts), so nothing is drawn from half the days.
  const [span, setSpan] = useState<DateSpan | null>(null);
  const latest = bounds?.max ?? todayIso();
  const wantSp = useMemo<DateSpan>(() => span ?? { from: addDaysIso(latest, -29), to: latest }, [span, latest]);
  // The latest week, each outlet's latest day and its latest counted day come first: the header and the "Latest counted day" button name the newest counted day.
  const loadSpan = useCallback(
    async (w: DateSpan) => {
      await ensureLatest();
      await ensureRange(w);
    },
    [ensureLatest, ensureRange],
  );
  const { span: sp, ready, busy } = useAppliedSpan(wantSp, loadSpan);
  const [dow, setDow] = useState<Dow>("all");
  const [query, setQuery] = useState("");
  const [st, setSt] = useState("all");
  const [region, setRegion] = useState("all");
  const [picked, setPicked] = useState("all");
  const clearPick = useCallback(() => setPicked("all"), []);
  // The outlet whose card is open. A pin or a row opens it, and Escape closes it.
  const [cardName, setCardName] = useState<string | null>(null);

  const all = useMemo(() => outletRows(store, daysByOutlet, sp, dow), [store, daysByOutlet, sp.from, sp.to, dow]); // eslint-disable-line react-hooks/exhaustive-deps
  // The newest day with a stock count in the whole store, offered as a quick button.
  const newest = useMemo(() => {
    let m = "";
    for (const k in store) {
      const d = store[k];
      if (!d.items?.length) continue;
      const iso = toIsoDate(d.date);
      if (iso > m) m = iso;
    }
    return m;
  }, [store]);
  const presets: DatePreset[] = [...datePresets(), { key: "d30", label: "Last 30 days", span: { from: addDaysIso(latest, -29), to: latest } }, ...(newest ? [{ key: "latest", label: "Latest counted day", span: { from: newest, to: newest } }] : [])];
  const dates = bounds ? { min: fromIso(bounds.min), max: fromIso(todayIso()) } : { min: new Date(2026, 0, 1), max: fromIso(todayIso()) };
  const periodText = spanText(sp);
  // An outlet with no data, or with no pin found yet, is not drawn on the map. It still shows in the table.
  const pins: MapPin[] = all.flatMap((r) =>
    r.on && r.lat !== null && r.lng !== null
      ? [{
          name: r.name,
          lat: r.lat,
          lng: r.lng,
          region: r.region,
          value: RM(r.total),
          hot: r.crit > 0,
          empty: false,
          title: `${r.name}: food variance ${RM(r.total)}, ${r.flagged} items flagged`,
          tip: `${r.name} · ${RM(r.total)} · ${r.flagged} flagged`,
        }]
      : [],
  );
  const withData = all.filter((r) => r.on);
  const critN = withData.filter((r) => r.status === "crit").length;

  const q = query.trim().toLowerCase();
  const filtered = all.filter(
    (r) =>
      (st === "all" || r.status === st) &&
      (region === "all" || r.region === region) &&
      (picked === "all" || r.name === picked) &&
      (!q || (r.name + " " + r.area).toLowerCase().includes(q)),
  );
  // The original order is A to Z.
  const ordered = useMemo(() => filtered.slice().sort((a, b) => a.name.localeCompare(b.name)), [filtered]);
  const view = useTableView(ordered, {
    resetKey: `${st}|${region}|${picked}|${q}|${sp.from}|${sp.to}|${dow}`,
    sorts: { name: (r) => r.name, region: (r) => r.region, days: (r) => r.days, last: (r) => (r.last ? r.last.split("/").reverse().join("") : ""), flagged: (r) => r.flagged, variance: (r) => (r.on ? r.total : 1e9), status: (r) => ST_RANK[r.status] },
  });
  const narrowed = st !== "all" || region !== "all" || picked !== "all" || q !== "" || span !== null || dow !== "all";
  const clearAll = () => {
    setSt("all");
    setRegion("all");
    setPicked("all");
    setQuery("");
    setSpan(null);
    setDow("all");
  };
  // The graphs add up the outlets that are showing, over the dates chosen. A picked outlet narrows them to that one.
  const shown = filtered.filter((r) => r.on);
  const shownKey = shown.map((r) => r.ok).join("|");
  const perf = useMemo(() => outletPerf(store, shown.map((r) => r.ok), sp, dow), [store, shownKey, sp.from, sp.to, dow]); // eslint-disable-line react-hooks/exhaustive-deps
  const byOutlet = useMemo(
    () =>
      shown
        .map((r) => {
          const o = outletPerf(store, r.ok, sp, dow);
          return { name: r.name, short: Math.round(o.short), crit: o.critItems > 0 };
        })
        .filter((r) => r.short > 0)
        .sort((x, y) => y.short - x.short)
        .slice(0, 12),
    [store, shownKey, sp.from, sp.to, dow], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const open = (r: OutletRow) => setCardName(r.name);
  const showView = (s: string) => {
    setSt((cur) => (cur === s ? "all" : s));
    setPicked("all");
  };

  // The first time, wait for the days of the dates, so nothing is drawn from half the days.
  if (!ready) return <PageSkeleton load={load} />;

  return (
    <>
      <PageHeader title="Outlets" subtitle={`${all.length} HQ outlets ·${withData.length} with data${newest ? ` · latest count ${fmtD(newest.split("-").reverse().join("/"))}` : ""}`} />

      <section aria-label="Summary" className="flex flex-col gap-2">
        <div className="grid gap-4 md:grid-cols-12">
          <div className="flex md:col-span-5">
            <Kpis
              vertical
              label="Outlets that need attention"
              kpis={[
                { key: "crit", label: "outlets with a critical item", count: critN, note: "Latest counted day has an item short by RM 50 or more.", tone: "danger", on: st === "crit", onPick: () => showView("crit") },
                { key: "data", label: "outlets with data", count: withData.length, note: "At least one counted day in these dates.", on: st === "good", onPick: () => showView("good") },
                { key: "none", label: "outlets with no data yet", count: all.length - withData.length, note: "No stock count in these dates.", on: st === "none", onPick: () => showView("none") },
              ]}
            />
          </div>
          <div className="flex md:col-span-7">
            <OutletMap
              pins={pins}
              selected={picked === "all" ? "" : picked}
              onSelect={(name) => {
                setPicked((p) => (p === name ? "all" : name));
                if (name !== picked) setCardName(name);
              }}
              onClear={clearPick}
              legend={[
                { label: "Figure: food variance of the latest day", swatch: "figure" },
                { label: "Has a critical item", swatch: "hot" },
                { label: "No data yet", swatch: "empty" },
                { label: "Selected outlet", swatch: "selected" },
              ]}
              help="Click an outlet to open its card and filter the list, click it again to show all."
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Click a figure or an outlet on the map to filter the list. Figures use the latest counted day of each outlet inside the dates chosen ({periodText}).</p>
      </section>

      <FilterBar
        active={[
          ...(span !== null ? [{ key: "span", label: `Days: ${spanText(wantSp)}`, onClear: () => setSpan(null) }] : []),
          ...(dow !== "all" ? [{ key: "dow", label: dowText(dow), onClear: () => setDow("all") }] : []),
          ...(st !== "all" ? [{ key: "st", label: `Status: ${ST_LABEL[st]}`, onClear: () => setSt("all") }] : []),
          ...(region !== "all" ? [{ key: "region", label: `Area: ${REGION_LABEL[region as keyof typeof REGION_LABEL]}`, onClear: () => setRegion("all") }] : []),
          ...(picked !== "all" ? [{ key: "picked", label: `Outlet: ${picked}`, onClear: () => setPicked("all") }] : []),
          ...(q ? [{ key: "q", label: `Search: “${query.trim()}”`, onClear: () => setQuery("") }] : []),
        ]}
        onClearAll={clearAll}
      >
        <FilterSearch value={query} onChange={setQuery} placeholder="Search outlets" />
        <DateRangeFilter label="Days" value={wantSp} onChange={setSpan} min={dates.min} max={dates.max} dow={dow} onDowChange={setDow} presets={presets} />
        {busy ? (
          <span role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-muted-foreground">
            <LoadRing value={null} size={16} />
            Loading the days for these dates…
          </span>
        ) : null}
        <FilterSelect
          boxed
          label="Status"
          value={st}
          onChange={setSt}
          options={(["all", "crit", "warn", "good", "none"] as const).map((k) => ({ value: k, label: ST_LABEL[k], meta: String(k === "all" ? all.length : all.filter((r) => r.status === k).length) }))}
        />
        <FilterSelect boxed label="Area" value={region} onChange={setRegion} options={[{ value: "all", label: "All areas" }, ...(Object.keys(REGION_LABEL) as (keyof typeof REGION_LABEL)[]).map((k) => ({ value: k as string, label: REGION_LABEL[k] }))]} />
      </FilterBar>

      <OutletCharts perf={perf} outlets={picked === "all" ? byOutlet : undefined} onPickOutlet={(name) => setPicked((cur) => (cur === name ? "all" : name))} />

      <Card className="gap-0 p-0 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
          <p aria-live="polite" className="text-sm">
            <b className="text-base font-semibold tabular-nums">
              {filtered.length} {filtered.length === 1 ? "outlet" : "outlets"}
            </b>
            {st !== "all" ? <span className="text-muted-foreground"> · {ST_LABEL[st]}</span> : null}
            {q ? <span className="text-muted-foreground"> · matching “{query.trim()}”</span> : null}
          </p>
          {narrowed ? (
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearAll}>
              Clear filters
            </Button>
          ) : null}
        </div>
        <div className="overflow-x-auto px-2 pb-2">
          <Table className="min-w-[900px]">
            <TableHeader>
              <TableRow>
                <SortHead label="Outlet" sortKey="name" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                <SortHead label="Area" sortKey="region" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Days loaded" sortKey="days" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Latest day" sortKey="last" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Items flagged" sortKey="flagged" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Variance" sortKey="variance" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Status" sortKey="status" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <TableHead className="text-center">Graphs</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.rows.map((r) => (
                <TableRow key={r.name} className="cursor-pointer" onClick={() => open(r)}>
                  <TableCell className="pl-3">
                    <button
                      type="button"
                      aria-label={`Open ${r.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        open(r);
                      }}
                      className={cn("rounded font-bold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", !r.on && "text-muted-foreground")}
                    >
                      {r.name}
                    </button>
                    <span className="block text-xs text-muted-foreground">{r.area}</span>
                  </TableCell>
                  <TableCell className="text-center">{REGION_LABEL[r.region]}</TableCell>
                  <TableCell className="text-center tabular-nums">{r.on ? r.days : "None"}</TableCell>
                  <TableCell className="text-center tabular-nums">{r.last ? fmtD(r.last) : "None"}</TableCell>
                  <TableCell className="text-center tabular-nums">{r.on ? r.flagged : "None"}</TableCell>
                  <TableCell className={cn("text-right font-bold tabular-nums", r.on && signTone(r.total))}>{r.on ? RM(r.total) : "None"}</TableCell>
                  <TableCell className="text-center">
                    <OutletState s={r.status} />
                  </TableCell>
                  <TableCell className="text-center">
                    {r.on ? (
                      <Link href={`/outlets/performance?o=${encodeURIComponent(r.ok)}`} onClick={(e) => e.stopPropagation()} className="text-sm font-medium text-primary hover:underline">
                        View graphs
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">None</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {filtered.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="font-semibold">No outlets match these filters</p>
              <Button variant="outline" className="mt-4" onClick={clearAll}>
                Clear filters
              </Button>
            </div>
          ) : null}
        </div>
        <TablePagination view={view} noun="outlets" note="Select an outlet to open its card." />
      </Card>
      <OutletSheet row={all.find((r) => r.name === cardName) ?? null} onClose={() => setCardName(null)} />
    </>
  );
}
