"use client";

import { Legend } from "@/components/chart-kit";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { useData } from "@/components/data-provider";
import { DateRangeFilter } from "@/components/date-range-filter";
import { FilterSelect } from "@/components/filter-select";
import { Kpis } from "@/components/kpi-strip";
import { PageHeader } from "@/components/page-header";
import { Chip, FilterBar, FilterSearch } from "@/components/sales-ui";
import { EmptyNote } from "@/components/stat-card";
import { SortHead, TablePagination } from "@/components/table-parts";
import { ComplianceBars, ComplianceTrend, HeatGrid, WeekdayBars } from "@/components/treeams-charts";
import type { BarRow } from "@/components/treeams-charts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { useTableView } from "@/hooks/use-table-view";
import { CTYPES, CTYPE_LABEL, TARGET } from "@/lib/treeams-mock";
import type { CType } from "@/lib/treeams-mock";
import { aggregate, byDay, byWeekday, datesOf, gridOf, heatByOutlet, heatByType, pctOf, periodsOf } from "@/lib/treeams-real";
import { fromIso, isOpen, spanText, todaySpan } from "@/lib/date-span";
import { todayIso } from "@/lib/today";
import type { DateSpan } from "@/lib/date-span";
import { cn } from "@/lib/utils";

type TState = "all" | "under" | "on";
type TStart = "all" | "some";
const T_STATE: { value: TState; label: string }[] = [
  { value: "all", label: "Any" },
  { value: "under", label: `Under ${TARGET}%` },
  { value: "on", label: `${TARGET}% or more` },
];
const T_START: { value: TStart; label: string }[] = [
  { value: "all", label: "Any" },
  { value: "some", label: "One or more" },
];
const TYPE_OPTIONS: { value: "all" | CType; label: string }[] = [{ value: "all", label: "All checklists" }, ...CTYPES.map((t) => ({ value: t, label: CTYPE_LABEL[t] }))];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export default function Treeams() {
  const { checklist } = useData();
  const dates = useMemo(() => datesOf(checklist), [checklist]);
  if (!Object.keys(checklist).length) {
    return (
      <>
        <PageHeader title="Treeams checklists" subtitle="Did each outlet finish its daily checklists, and on which days it slipped." />
        <EmptyNote>No checklist data yet. Upload the Treeams checklist report (.xlsx) on the Upload page, then it shows here.</EmptyNote>
      </>
    );
  }
  if (!dates.length) {
    return (
      <>
        <PageHeader title="Treeams checklists" subtitle="Did each outlet finish its daily checklists, and on which days it slipped." />
        <EmptyNote>The checklist data saved earlier has no day by day figures. Upload the Treeams checklist report (.xlsx) again on the Upload page and the charts will show.</EmptyNote>
      </>
    );
  }
  return <TreeamsView checklist={checklist} dates={dates} />;
}

function TreeamsView({ checklist, dates }: { checklist: ReturnType<typeof useData>["checklist"]; dates: string[] }) {
  const [periodKey, setPeriodKey] = useState("all");
  const [custom, setCustom] = useState<DateSpan | null>(todaySpan); // opens on today; dates picked on the calendar, instead of a ready-made period
  const [ctype, setCtype] = useState<"all" | CType>("all");
  const [q, setQ] = useState("");
  // Selecting an outlet makes the whole page about it.
  const [selO, setSelO] = useState<number | null>(null);
  const [tq, setTq] = useState("");
  const [tstate, setTstate] = useState<TState>("all");
  const [tstart, setTstart] = useState<TStart>("all");

  const periods = useMemo(() => periodsOf(dates), [dates]);
  const last = dates[dates.length - 1];
  const cut = (to: string) => (to > last ? last : to); // a month ends on its 31st in the list, so cut it to the last day with data
  const presets = useMemo(() => {
    const list = periods.map((p) => ({ key: p.key, label: p.label, span: { from: p.from, to: cut(p.to) } }));
    return [list[0], { key: "today", label: "Today", span: todaySpan() }, ...list.slice(1)];
  }, [periods]); // eslint-disable-line react-hooks/exhaustive-deps
  const pd = useMemo(() => (custom ? { key: "custom", label: spanText(custom), from: custom.from, to: custom.to } : (periods.find((p) => p.key === periodKey) ?? periods[0])), [custom, periods, periodKey]);
  const pickDates = (s: DateSpan) => {
    const hit = isOpen(s) ? presets[0] : presets.find((p) => p.key !== "today" && p.span.from === s.from && p.span.to === s.to); // "today" is not a period of the list, so it stays a custom pick
    setCustom(hit ? null : s);
    if (hit) setPeriodKey(hit.key);
  };
  const g = useMemo(() => gridOf(checklist, pd), [checklist, pd]);
  const types = useMemo<CType[]>(() => (ctype === "all" ? CTYPES : [ctype]), [ctype]);
  const needle = q.trim().toLowerCase();
  const nameOf = (o: number) => g.outlets[o].name;

  // Every outlet the filters let through, with its own totals for the checklists chosen and for all of them.
  const rows = useMemo(
    () =>
      g.outlets
        .map((_, o) => o)
        .filter((o) => !needle || g.outlets[o].name.toLowerCase().includes(needle))
        .map((o) => ({ o, a: aggregate(g, [o], types), all: aggregate(g, [o], CTYPES) }))
        .filter((r) => r.a.days > 0),
    [g, types, needle],
  );
  const pool = useMemo(() => rows.map((r) => r.o), [rows]);
  const focus = useMemo(() => (selO !== null && pool.includes(selO) ? [selO] : pool), [selO, pool]);
  const sel = selO !== null && pool.includes(selO) ? selO : null;
  const a = useMemo(() => aggregate(g, focus, types), [g, focus, types]);
  const net = useMemo(() => aggregate(g, pool, types), [g, pool, types]);
  const scope = sel !== null ? nameOf(sel) : "all outlets";

  const pct = pctOf(a);
  const under = rows.filter((r) => pctOf(r.a) < TARGET).length;
  const worst = useMemo(() => [...rows].sort((x, y) => pctOf(x.a) - pctOf(y.a)), [rows]);

  // Bars: the ten outlets furthest under the target, and the one chosen if it is not among them.
  const outletBars: BarRow[] = useMemo(() => {
    const top = worst.slice(0, 10);
    if (sel !== null && !top.some((r) => r.o === sel)) {
      const r = worst.find((x) => x.o === sel);
      if (r) top.push(r);
    }
    return top.map((r) => ({
      key: String(r.o),
      name: g.outlets[r.o].name,
      pct: pctOf(r.a),
      selected: sel === r.o,
      tip: [["Checklists done", `${r.a.done} of ${r.a.exp}`], ["Checklists not done", String(r.a.notStarted)]],
    }));
  }, [worst, sel, g]);

  // The checklist bars are not narrowed by the checklist chosen, so the one you picked stays in view.
  const typeAgg = useMemo(() => aggregate(g, focus, CTYPES), [g, focus]);
  const typeBars: BarRow[] = CTYPES.map((t) => ({
    key: t,
    name: CTYPE_LABEL[t],
    pct: pctOf(typeAgg.byType[t]),
    selected: ctype === t,
    tip: [["Checklists done", `${typeAgg.byType[t].done} of ${typeAgg.byType[t].exp}`], ["Checklists not done", String(typeAgg.byType[t].notStarted)]],
  }));
  const worstType = [...typeBars.filter((b) => typeAgg.byType[b.key as CType].exp > 0)].sort((x, y) => x.pct - y.pct)[0];

  const trend = useMemo(() => byDay(g, focus, types), [g, focus, types]);
  const weekday = useMemo(() => byWeekday(g, focus, types), [g, focus, types]);
  const lowDay = [...weekday.filter((d) => d.pct > 0 || d.notStarted > 0)].sort((x, y) => x.pct - y.pct)[0];
  const skippers = useMemo(() => [...rows].sort((x, y) => y.a.notStarted - x.a.notStarted).filter((r) => r.a.notStarted > 0).slice(0, 6), [rows]);

  // The grid: the twelve outlets furthest under the target, or the checklists of the outlet chosen.
  const heat = useMemo(() => {
    if (sel !== null) return heatByType(g, sel, types);
    return heatByOutlet(g, worst.slice(0, 12).map((r) => r.o), types);
  }, [g, sel, worst, types]);

  // The table narrows its own rows, on top of the filters at the head of the page.
  const tNarrowed = !!tq || tstate !== "all" || tstart !== "all";
  const clearTable = () => {
    setTq("");
    setTstate("all");
    setTstart("all");
  };
  const tableRows = useMemo(() => {
    const t = tq.trim().toLowerCase();
    return rows
      .filter((r) => (!t || g.outlets[r.o].name.toLowerCase().includes(t)) && (tstate === "all" || (tstate === "under" ? pctOf(r.a) < TARGET : pctOf(r.a) >= TARGET)) && (tstart === "all" || r.a.notStarted > 0))
      .sort((x, y) => pctOf(x.a) - pctOf(y.a));
  }, [rows, tq, tstate, tstart, g]);
  const tv = useTableView(tableRows, {
    pageSize: 10,
    resetKey: `${pd.key}|${ctype}|${q}|${tq}|${tstate}|${tstart}`,
    sorts: {
      name: (r) => nameOf(r.o),
      pct: (r) => pctOf(r.a),
      opening: (r) => pctOf(r.all.byType.opening),
      closing: (r) => pctOf(r.all.byType.closing),
      manager: (r) => pctOf(r.all.byType.manager),
      cash: (r) => pctOf(r.all.byType.cash),
      ns: (r) => r.a.notStarted,
    },
  });

  const reset = () => {
    setPeriodKey("all");
    setCustom(null);
    setCtype("all");
    setQ("");
    setSelO(null);
  };
  const rank = sel !== null ? worst.findIndex((r) => r.o === sel) + 1 : 0;
  const pickOutlet = (k: string) => setSelO((s) => (s === +k ? null : +k));
  const pickType = (k: string) => setCtype((c) => (c === k ? "all" : (k as CType)));
  const days = g.days.map((d) => ({ label: d.label, sub: d.sub }));

  return (
    <>
      <PageHeader title="Treeams checklists" subtitle="Did each outlet finish its daily checklists, and on which days it slipped. From the uploaded Treeams report." />

      {sel !== null ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <nav aria-label="Path" className="flex flex-wrap items-center gap-1.5 text-sm">
            <Button variant="outline" size="sm" onClick={() => setSelO(null)} aria-label="Back to all outlets">
              <ArrowLeft aria-hidden /> Back
            </Button>
            <ol className="flex flex-wrap items-center gap-1.5">
              <li>
                <button type="button" onClick={() => setSelO(null)} className="rounded text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                  All outlets
                </button>
              </li>
              <li aria-hidden className="text-muted-foreground"><ChevronRight className="size-3.5" /></li>
              <li aria-current="page" className="font-semibold">{nameOf(sel)}</li>
            </ol>
          </nav>
          <p className="text-sm text-muted-foreground">Number {rank} of {rows.length} outlets, lowest first. {pct.toFixed(1)}%, all outlets {pctOf(net).toFixed(1)}%.</p>
        </div>
      ) : null}

      <FilterBar
        active={[
          ...(pd.key !== "all" ? [{ key: "period", label: `Dates: ${pd.label}`, onClear: () => pickDates({ from: "", to: "" }) }] : []),
          ...(ctype !== "all" ? [{ key: "type", label: `Checklist: ${CTYPE_LABEL[ctype]}`, onClear: () => setCtype("all") }] : []),
          ...(q ? [{ key: "q", label: `Outlet: “${q}”`, onClear: () => setQ("") }] : []),
        ]}
        onClearAll={reset}
        summary={`${sel !== null ? nameOf(sel) : `${rows.length} outlets`} · ${pd.label} · ${ctype === "all" ? "all checklists" : CTYPE_LABEL[ctype].toLowerCase()}`}
      >
        <FilterSearch value={q} onChange={setQ} placeholder="Search outlets" />
        <DateRangeFilter label="Dates" value={{ from: pd.from, to: cut(pd.to) }} onChange={pickDates} min={fromIso(dates[0])} max={fromIso(todayIso())} presets={presets} />
        <FilterSelect boxed label="Checklist" value={ctype} onChange={(v) => setCtype(v as "all" | CType)} options={TYPE_OPTIONS} />
      </FilterBar>

      <section aria-label="Summary">
        <Kpis
          label="Checklist summary"
          columns={4}
          stacked
          kpis={[
            { key: "pct", count: `${pct.toFixed(1)}%`, label: `of checklists done · target ${TARGET}%`, note: `Checklists marked Completed out of the checklists the report marks, ${pd.label}, ${scope}. ${a.done.toLocaleString("en")} of ${a.exp.toLocaleString("en")}.`, tone: pct < TARGET - 5 ? "danger" : pct < TARGET ? "warning" : undefined },
            { key: "under", count: `${under} of ${rows.length}`, label: `outlets under ${TARGET}%`, note: `Outlets whose checklists done is under the ${TARGET}% target for the checklists chosen.`, tone: under ? "warning" : undefined },
            { key: "ns", count: a.notStarted, label: "checklists not done", note: "A checklist that was Open, In Progress or Closed instead of Completed.", tone: a.notStarted ? "warning" : undefined },
            { key: "days", count: g.days.length, label: "days in this period", note: "Days the Treeams report has a mark for, across all outlets." },
          ]}
        />
      </section>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="Outlets and checklists" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-7 lg:border-r lg:border-b-0">
            <div>
              <h2 className="text-base font-semibold">Checklists done, by outlet</h2>
              <p className="text-xs text-muted-foreground">The ten outlets furthest under the {TARGET}% target. {under} of {rows.length} are under it. Click one to look at it.</p>
            </div>
            <ComplianceBars nameTitle="Outlet" rows={outletBars} hasSelection={sel !== null} onPick={pickOutlet} hint="Click to look at this outlet" label={`Checklists done for the ten lowest outlets against the ${TARGET} percent target. ${under} of ${rows.length} outlets are under it.`} />
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-primary/90" /> Under the target</span>
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-muted-foreground/60" /> On target</span>
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block h-0 w-4 border-t-2 border-dashed border-muted-foreground" /> Target</span>
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-5">
            <div>
              <h2 className="text-base font-semibold">Checklists done, by type</h2>
              <p className="text-xs text-muted-foreground">{cap(scope)}. {worstType ? `${worstType.name} is the weakest at ${Math.round(worstType.pct)}%.` : ""} Click one to show only that checklist.</p>
            </div>
            <ComplianceBars nameTitle="Checklist" rows={typeBars} hasSelection={ctype !== "all"} onPick={pickType} hint="Click to show only this checklist" label={`Checklists done for each type against the ${TARGET} percent target. ${worstType ? `${worstType.name} is the weakest.` : ""}`} />
            <Legend items={[{ color: "var(--primary)", label: "Under the target" }, { color: "var(--muted-foreground)", label: "On target" }, { color: "var(--muted-foreground)", shape: "dash", label: `Target ${TARGET}%` }]} />
            <p className="text-xs text-muted-foreground">Opening is done before the doors open, Closing after the last order, Manager is the daily objectives and hourly tasks and Cash is the cash deposit.</p>
          </div>
        </section>
      </Card>

      <Card className="gap-3 p-6 shadow-sm">
        <section aria-label="Day by day">
          <div className="mb-3">
            <h2 className="text-base font-semibold">{sel !== null ? `${nameOf(sel)}, each checklist day by day` : "Day by day, the twelve lowest outlets"}</h2>
            <p className="text-xs text-muted-foreground">
              {sel !== null ? "Look along a row for a checklist that slips on the same days." : "Look along a row for an outlet that keeps slipping and down a column for a day that went wrong everywhere. Click a name to look at that outlet."}
            </p>
          </div>
          <HeatGrid
            rows={heat}
            days={days}
            onPick={sel !== null ? undefined : pickOutlet}
            nameHead={sel !== null ? "Checklist" : "Outlet"}
            label={`${heat.length} ${sel !== null ? "checklists" : "outlets"} by ${days.length} days, each square showing the share of checklists done that day.`}
          />
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-success/30" /> {TARGET}% or more</span>
            <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-warning/60" /> 70% to {TARGET}%</span>
            <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-danger/70" /> Under 70%</span>
            <span className="flex items-center gap-1.5"><i aria-hidden className="inline-flex size-2.5 items-center justify-center rounded-[3px] bg-danger/80 text-[8px] leading-none font-bold">×</i> None done</span>
            <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-muted/50 ring-1 ring-border" /> No mark</span>
          </p>
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="Trend" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-7 lg:border-r lg:border-b-0">
            <div>
              <h2 className="text-base font-semibold">Checklists done, day by day</h2>
              <p className="text-xs text-muted-foreground">{cap(scope)}. The line is the share of checklists done, the columns are checklists not done.</p>
            </div>
            <ComplianceTrend data={trend} label="Share of checklists done each day as a line against the target, with the checklists not done as columns." />
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block h-0.5 w-4 rounded bg-primary" /> Checklists done</span>
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-muted-foreground/45" /> Checklists not done</span>
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block h-0 w-4 border-t-2 border-dashed border-muted-foreground" /> Target</span>
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-5">
            <div>
              <h2 className="text-base font-semibold">Checklists done, by day of the week</h2>
              <p className="text-xs text-muted-foreground">{lowDay ? `${lowDay.label} is the lowest at ${lowDay.pct.toFixed(1)}%. ` : ""}Busy days push the closing routine aside.</p>
            </div>
            <WeekdayBars data={weekday} label="Share of checklists done on each day of the week against the target." />
            <Legend items={[{ color: "var(--primary)", label: "Under the target" }, { color: "var(--muted-foreground)", label: "On target" }, { color: "var(--muted-foreground)", shape: "dash", label: `Target ${TARGET}%` }]} />
          </div>
        </section>
      </Card>

      <Card className="gap-4 p-6 shadow-sm">
        <section aria-label="Checklists not done">
          <div>
            <h2 className="text-base font-semibold">Checklists not done</h2>
            <p className="text-xs text-muted-foreground">The outlets with the most checklists not completed. These are the ones to call.</p>
          </div>
          {skippers.length ? (
            <ul className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2" aria-label="Outlets with the most checklists not done">
              {skippers.map((r) => (
                <li key={r.o} className="flex items-baseline justify-between gap-3 text-sm tabular-nums">
                  <button type="button" onClick={() => setSelO(r.o)} aria-label={`Look at ${nameOf(r.o)}`} className="min-w-0 truncate rounded text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                    {nameOf(r.o)}
                  </button>
                  <span className="shrink-0"><b className="font-semibold">{r.a.notStarted}</b> <span className="text-muted-foreground">of {r.a.cells}</span></span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">Every checklist was completed.</p>
          )}
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <div className="px-4 pt-4">
          <h2 className="text-base font-semibold">Checklists by outlet</h2>
          <p className="text-xs text-muted-foreground">Lowest first. The first figure follows the checklist filter, the four after it always show every checklist. Click an outlet name to look at it.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
          <FilterSearch value={tq} onChange={setTq} placeholder="Search this table" />
          <FilterSelect boxed label="Checklists done" value={tstate} onChange={(v) => setTstate(v as TState)} options={T_STATE} />
          <FilterSelect boxed label="Not done" value={tstart} onChange={(v) => setTstart(v as TStart)} options={T_START} />
        </div>
        {tNarrowed ? (
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
            {tq ? <Chip label={`Search: “${tq}”`} onClear={() => setTq("")} /> : null}
            {tstate !== "all" ? <Chip label={`Checklists done: ${T_STATE.find((o) => o.value === tstate)!.label}`} onClear={() => setTstate("all")} /> : null}
            {tstart !== "all" ? <Chip label="Not done: one or more" onClear={() => setTstart("all")} /> : null}
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearTable}>Clear all</Button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-4 py-3">
          <p aria-live="polite" className="text-sm">
            <b className="text-base font-semibold tabular-nums">{tableRows.length} {tableRows.length === 1 ? "outlet" : "outlets"}</b>
            <span className="text-muted-foreground tabular-nums"> · {tableRows.filter((r) => pctOf(r.a) < TARGET).length} under {TARGET}%</span>
            {q ? <span className="text-muted-foreground"> · matching “{q.trim()}”</span> : null}
            {tq ? <span className="text-muted-foreground"> · in this table matching “{tq.trim()}”</span> : null}
          </p>
          {tNarrowed ? <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearTable}>Clear filters</Button> : null}
        </div>
        <div className="overflow-x-auto px-2 pb-2">
          <Table className="min-w-[760px]">
            <TableHeader>
              <TableRow>
                <SortHead label="Outlet" sortKey="name" sort={tv.sort} onSort={tv.toggleSort} className="text-left" />
                <SortHead label="Checklists done" sortKey="pct" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                {CTYPES.map((t) => (
                  <SortHead key={t} label={CTYPE_LABEL[t]} sortKey={t} sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                ))}
                <SortHead label="Not done" sortKey="ns" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {tv.rows.map((r) => (
                <TableRow key={r.o} className={cn(sel === r.o && "bg-muted/50")}>
                  <TableCell className="pl-3">
                    <button type="button" onClick={() => setSelO((s) => (s === r.o ? null : r.o))} aria-label={`Look at ${nameOf(r.o)}`} className={cn("rounded text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring", sel === r.o && "text-primary")}>
                      {nameOf(r.o)}
                    </button>
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      {pctOf(r.a) < TARGET ? <i aria-hidden className="size-2 rounded-full bg-danger" /> : <i aria-hidden className="size-2" />}
                      {pctOf(r.a).toFixed(1)}%
                    </span>
                  </TableCell>
                  {CTYPES.map((t) => (
                    <TableCell key={t} className="text-right tabular-nums">{r.all.byType[t].exp ? `${Math.round(pctOf(r.all.byType[t]))}%` : "—"}</TableCell>
                  ))}
                  <TableCell className="text-right tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      {r.a.notStarted ? <i aria-hidden className="size-2 rounded-full bg-warning" /> : <i aria-hidden className="size-2" />}
                      {r.a.notStarted}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!tableRows.length ? (
            <div className="px-4 py-12 text-center">
              <p className="font-semibold">No outlets match these filters</p>
              <Button variant="outline" className="mt-4" onClick={clearTable}>Clear filters</Button>
            </div>
          ) : null}
        </div>
        <TablePagination view={tv} noun="outlets" note={`Checklists done is the checklists marked Completed out of the checklists marked in the report. Open, In Progress and Closed all count as not done. Under the target means below ${TARGET}%.`} />
      </Card>
    </>
  );
}
