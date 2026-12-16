"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useData } from "@/components/data-provider";
import { CHECK_LABEL, CheckBars, GapTrend } from "@/components/discipline-charts";
import type { CheckKey, DayPoint } from "@/components/discipline-charts";
import { DateRangeFilter } from "@/components/date-range-filter";
import { FilterSearchSelect, FilterSelect } from "@/components/filter-select";
import { GrnCrossCheck } from "@/components/grn-recon";
import { Tip } from "@/components/tip";
import { CheckStatus } from "@/components/item-status";
import { Kpis } from "@/components/kpi-strip";
import { OutletMap } from "@/components/outlet-map";
import { PageHeader } from "@/components/page-header";
import { Chip, FilterBar, FilterSearch } from "@/components/sales-ui";
import { SortHead, TablePagination } from "@/components/table-parts";
import { WeeklyCompliance } from "@/components/weekly-compliance";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { useGrnDays } from "@/hooks/use-grn-days";
import { useTableView } from "@/hooks/use-table-view";
import { RM, dKey, fmtD, fmtS, norm, signTone } from "@/lib/calc";
import { dayRows } from "@/lib/checks";
import { summaryDayRows } from "@/lib/day-summary";
import type { DayRow } from "@/lib/checks";
import { NO_SPAN, datePresets, dowText, fromIso, inFilter, isOpen, spanText, todaySpan, type DateSpan, type Dow } from "@/lib/date-span";
import { todayIso } from "@/lib/today";
import type { DatePreset } from "@/components/date-range-filter";
import { outletLocations } from "@/lib/outlet-locations";
import type { MapPin } from "@/lib/outlet-pins";
import { cn } from "@/lib/utils";

const SHOW_LABEL: Record<string, string> = { all: "All outlet days", missing: "Something missing", ok: "Complete" };
type TState = "all" | "missing" | "done";
const T_STATE: { value: TState; label: string }[] = [
  { value: "all", label: "Any" },
  { value: "missing", label: "Missing" },
  { value: "done", label: "Done" },
];
// A GRN is a delivery record, not a check, so its filter asks whether the day had one and not whether it is missing.
type GState = "all" | "has" | "none";
const G_STATE: { value: GState; label: string }[] = [
  { value: "all", label: "Any" },
  { value: "has", label: "Has a GRN" },
  { value: "none", label: "No GRN" },
];

// A GRN is shown like the Weekly compliance board shows it: DONE when one was uploaded that day, a grey dash when none was (no delivery).
function GrnCell({ has, n }: { has: boolean; n: number }) {
  return has ? (
    <Tip text={n ? `${n} ${n === 1 ? "GRN was" : "GRNs were"} uploaded for this day. The Stock Movement match is in the GRN cross-check below.` : "A GRN is loaded for this day."}>
      <span className="inline-flex flex-col items-center leading-tight">
        <span className="text-xs font-bold text-success">DONE</span>
        {n ? <span className="text-xs text-muted-foreground tabular-nums">{n} GRN</span> : null}
      </span>
    </Tip>
  ) : (
    <Tip text="No GRN was uploaded for this day, so there was no delivery to record. This is not a gap.">
      <span className="inline-flex flex-col items-center leading-tight">
        <span className="text-xs font-bold text-muted-foreground/60">—</span>
        <span className="text-xs text-muted-foreground">no delivery</span>
      </span>
    </Tip>
  );
}

export default function Discipline() {
  const { store, grnDocs, setOutlet, bounds, ensureRange, daySummary, ensureSummary } = useData();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [show, setShow] = useState("all");
  const [span, setSpan] = useState<DateSpan>(todaySpan);
  const [dow, setDow] = useState<Dow>("all");
  // The short summary of every saved day (day_summary) is read once. When it is complete this page needs nothing else, so it does not read every
  // full day (that took over a minute). Until then, or when the table is not there, the page reads the full days as it always did.
  useEffect(() => {
    void ensureSummary();
  }, [ensureSummary]);
  const summaryReady = daySummary.status === "ready";
  // Days older than the first month load when their dates are asked for. With no dates chosen every saved day is wanted, unless the summary
  // stands in for them. With dates chosen those days still load in full, because the GRN cross-check below reads them.
  useEffect(() => {
    if (daySummary.status === "idle" || daySummary.status === "loading") return; // wait until it is known whether the summary can be used
    if (summaryReady && isOpen(span)) return;
    void ensureRange(span);
  }, [ensureRange, span, daySummary.status, summaryReady]);
  const [picked, setPicked] = useState("all"); // an outlet name from the map, or "all"
  const clearPick = useCallback(() => setPicked("all"), []);
  // The charts filter the table too: a check that is missing, or one day.
  const [gap, setGap] = useState<CheckKey | "">("");
  const [day, setDay] = useState("");
  // The filters of the table itself, apart from the ones at the head of the page.
  const [tq, setTq] = useState("");
  const [tcount, setTcount] = useState<TState>("all");
  const [tgrn, setTgrn] = useState<GState>("all");
  const [tded, setTded] = useState<TState>("all");

  const grnDays = useGrnDays(); // how many GRNs were uploaded on each outlet day, from the grn_check table and the days loaded
  const rows = useMemo(() => (summaryReady ? summaryDayRows(daySummary.rows, grnDocs, grnDays) : dayRows(store, grnDocs)), [summaryReady, daySummary.rows, store, grnDocs, grnDays]);
  // The outlet can be chosen on the map, in the grid or here. All three set the same filter.
  const outletOptions = useMemo(() => [{ value: "all", label: "All outlets" }, ...[...new Set(rows.map((r) => r.outlet))].sort((a, b) => a.localeCompare(b)).map((n) => ({ value: n, label: n }))], [rows]);
  const pickedKey = picked === "all" ? "" : norm(picked);
  const q = query.trim().toLowerCase();

  // The figures and the map count the outlet and dates chosen, whatever the Checks filter is.
  const scoped = rows.filter((r) => inFilter(r.iso, span, dow) && (!pickedKey || r.ok === pickedKey));
  const done = (r: DayRow, k: CheckKey) => (k === "count" ? r.counted : r.ded);
  // The table has its own filters on top of these: a search, for each check only the days where it is missing or done, and whether the day had a GRN.
  const tneedle = tq.trim().toLowerCase();
  const tstate = (r: DayRow, k: CheckKey, v: TState) => v === "all" || (v === "done") === done(r, k);
  const nGrnDays = scoped.filter((r) => r.grn).length;
  const filtered = scoped.filter(
    (r) =>
      (show === "all" || (show === "ok" ? r.complete : !r.complete)) &&
      (!gap || !done(r, gap)) &&
      (!day || r.iso === day) &&
      (!q || (r.outlet + " " + fmtD(r.date) + " " + r.date).toLowerCase().includes(q)) &&
      (!tneedle || (r.outlet + " " + fmtD(r.date) + " " + r.date).toLowerCase().includes(tneedle)) &&
      tstate(r, "count", tcount) &&
      (tgrn === "all" || (tgrn === "has") === r.grn) &&
      tstate(r, "ded", tded),
  );

  // What the charts draw: the same days as the figures, not narrowed by the chart choice, so the bar or column picked stays in view.
  const checkRows = (["count", "ded"] as CheckKey[]).map((key) => ({ key, done: scoped.filter((r) => done(r, key)).length, total: scoped.length }));
  const dayList = useMemo(() => {
    const m = new Map<string, string>();
    scoped.forEach((r) => m.set(r.iso, r.date));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([iso, date]) => ({ iso, label: fmtS(date), sub: fromIso(iso).toLocaleDateString("en-GB", { weekday: "short" }) }));
  }, [scoped]);
  const trend: DayPoint[] = dayList.map((d) => {
    const mine = scoped.filter((r) => r.iso === d.iso);
    return { ...d, count: mine.filter((r) => !r.counted).length, ded: mine.filter((r) => !r.ded).length, days: mine.length, complete: mine.filter((r) => r.complete).length };
  });

  // One outlet on one day is one "outlet day", so the total is roughly outlets × calendar days.
  const scopedOutlets = new Set(scoped.map((r) => r.ok)).size;
  const scopedDays = new Set(scoped.map((r) => r.iso)).size;
  const missingDays = scoped.filter((r) => !r.complete).length;
  const outletsMissing = new Set(scoped.filter((r) => !r.complete).map((r) => r.ok)).size;

  // The map shows every outlet, so it counts the missing checks of each one for the chosen dates only.
  // An outlet with no data, or with no pin found yet, is not drawn.
  const pins: MapPin[] = outletLocations.flatMap((l) => {
    if (l.lat === null || l.lng === null || rows.every((r) => r.ok !== norm(l.name))) return [];
    const mine = rows.filter((r) => r.ok === norm(l.name) && inFilter(r.iso, span, dow));
    const miss = mine.filter((r) => !r.complete).length;
    const words = `${miss} of ${mine.length} days with a missing check`;
    return [{ name: l.name, lat: l.lat, lng: l.lng, region: l.region, value: String(miss), hot: miss > 0, empty: false, title: `${l.name}: ${words}`, tip: `${l.name} · ${words}` }];
  });

  const view = useTableView(filtered, {
    resetKey: `${show}|${q}|${span.from}|${span.to}|${dow}|${picked}|${gap}|${day}|${tq}|${tcount}|${tgrn}|${tded}`,
    sorts: { outlet: (r) => r.outlet, date: (r) => dKey(r.date), count: (r) => Number(r.counted), grn: (r) => Number(r.grn), ded: (r) => Number(r.ded), variance: (r) => r.total },
  });

  const dates = rows.map((r) => r.iso).filter(Boolean).sort();
  // The calendar reaches every saved day, not only the ones loaded so far.
  const min = bounds ? fromIso(bounds.min) : dates.length ? fromIso(dates[0]) : new Date(2026, 0, 1);
  const max = fromIso(todayIso()); // the calendar runs up to today, even before today's files are uploaded
  const presets: DatePreset[] = datePresets();
  const tNarrowed = tq !== "" || tcount !== "all" || tgrn !== "all" || tded !== "all";
  const narrowed = show !== "all" || !isOpen(span) || dow !== "all" || picked !== "all" || q !== "" || gap !== "" || day !== "" || tNarrowed;
  const clearTable = () => {
    setTq("");
    setTcount("all");
    setTgrn("all");
    setTded("all");
  };
  const clearEverything = () => {
    clearAll();
    clearTable();
  };
  const clearAll = () => {
    setShow("all");
    setSpan(NO_SPAN);
    setDow("all");
    setPicked("all");
    setQuery("");
    setGap("");
    setDay("");
  };
  const toggleShow = (v: string) => setShow((s) => (s === v ? "all" : v));
  const nOutlets = new Set(rows.map((r) => r.ok)).size;

  return (
    <>
      <PageHeader title="Count & GRN" subtitle={`Do the outlets count stock and deduct their sales every day? A GRN shows the days goods were delivered. · ${rows.length.toLocaleString("en")} outlet days loaded (one row for each outlet on each day)`} />

      {daySummary.status === "incomplete" ? (
        <Card className="flex-row flex-wrap items-center justify-between gap-3 p-4 shadow-sm">
          <p className="text-sm">
            <b>The short summary is not complete</b> ({daySummary.mismatch.toLocaleString("en")} {daySummary.mismatch === 1 ? "day differs" : "days differ"} from what is saved), so this page is reading every full day. It is slow. The database keeps the summary up to date by itself, so reloading the page usually clears this.
          </p>
          <Button size="sm" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </Card>
      ) : null}

      <FilterBar
        active={[
          ...(picked !== "all" ? [{ key: "outlet", label: `Outlet: ${picked}`, onClear: () => setPicked("all") }] : []),
          ...(show !== "all" ? [{ key: "show", label: `Checks: ${SHOW_LABEL[show]}`, onClear: () => setShow("all") }] : []),
          ...(!isOpen(span) ? [{ key: "span", label: `Days: ${spanText(span)}`, onClear: () => setSpan(NO_SPAN) }] : []),
          ...(dow !== "all" ? [{ key: "dow", label: dowText(dow), onClear: () => setDow("all") }] : []),
          ...(gap ? [{ key: "gap", label: `Missing: ${CHECK_LABEL[gap]}`, onClear: () => setGap("") }] : []),
          ...(day ? [{ key: "day", label: `Day: ${dayList.find((d) => d.iso === day)?.label ?? day}`, onClear: () => setDay("") }] : []),
          ...(q ? [{ key: "q", label: `Search: “${query.trim()}”`, onClear: () => setQuery("") }] : []),
        ]}
        onClearAll={clearAll}
        summary={`${picked === "all" ? "all outlets" : picked} · ${isOpen(span) ? "all loaded days" : spanText(span)} · ${scoped.length.toLocaleString("en")} outlet days over ${new Set(scoped.map((r) => r.iso)).size} calendar days, ${missingDays.toLocaleString("en")} with a missing check`}
      >
        <FilterSearch value={query} onChange={setQuery} placeholder="Search outlet or day" />
        <FilterSearchSelect label="Outlet" value={picked} onChange={setPicked} options={outletOptions} searchPlaceholder="Search outlets" />
        <FilterSelect
          boxed
          label="Checks"
          value={show}
          onChange={setShow}
          options={[
            { value: "all", label: "All outlet days", meta: String(scoped.length) },
            { value: "missing", label: "Something missing", meta: String(missingDays) },
            { value: "ok", label: "Complete", meta: String(scoped.length - missingDays) },
          ]}
        />
        <DateRangeFilter label="Days" value={span} onChange={setSpan} min={min} max={max} dow={dow} onDowChange={setDow} presets={presets} />
      </FilterBar>

      <section aria-label="Summary" className="flex flex-col gap-2">
        <div className="flex flex-col gap-4">
          <div className="flex">
            <Kpis
              aligned
              label="Counting and receiving"
              kpis={[
                { key: "total", label: `outlets · ${scopedDays} days`, count: scopedOutlets, note: `${scopedDays ? `${dayList[0].label} to ${dayList[dayList.length - 1].label}. ` : ""}${scopedOutlets} outlets over ${scopedDays} days make ${scoped.length.toLocaleString("en")} outlet days: one outlet on one day is one outlet day, so this is not ${scoped.length.toLocaleString("en")} calendar days.` },
                { key: "missing", label: `of ${scopedOutlets} outlets incomplete per day`, count: scopedDays ? Math.round(missingDays / scopedDays) : 0, note: `${missingDays.toLocaleString("en")} outlet days with a missing check (stock count or POS deductions), spread over ${scopedDays} days.`, tone: "warning", on: show === "missing", onPick: () => toggleShow("missing") },
                { key: "ok", label: "of days fully complete", sign: scoped.length - missingDays, count: `${scoped.length ? (((scoped.length - missingDays) / scoped.length) * 100).toFixed(1) : "0.0"}%`, note: `${(scoped.length - missingDays).toLocaleString("en")} of ${scoped.length.toLocaleString("en")} outlet days have the stock count and the POS deductions.`, on: show === "ok", onPick: () => toggleShow("ok") },
              ]}
            />
          </div>
          <div className="flex">
            <OutletMap
              pins={pins}
              selected={picked === "all" ? "" : picked}
              onSelect={(name) => setPicked((p) => (p === name ? "all" : name))}
              onClear={clearPick}
              legend={[
                { label: "Number: outlet days with a missing check", swatch: "figure" },
                { label: "Has a missing check", swatch: "hot" },
                { label: "No data yet", swatch: "empty" },
                { label: "Selected outlet", swatch: "selected" },
              ]}
              help="Click an outlet to filter the days, click it again to show all."
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Click a figure or an outlet to filter the days. Figures follow the outlet and the dates chosen above.</p>
      </section>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="Trend and status" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-7 lg:border-r lg:border-b-0">
            <div>
              <h2 className="text-base font-semibold">What went missing, day by day</h2>
              <p className="text-xs text-muted-foreground">Each column is a day, stacked by the checks that were missing across the outlets. Click a day to show only that day below.</p>
            </div>
            {trend.length ? (
              <GapTrend data={trend} selected={day} onPick={(iso) => setDay((d) => (d === iso ? "" : iso))} label={`Checks missing each day for ${trend.length} days. ${missingDays} of ${scoped.length} outlet days have something missing.`} />
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">No days loaded for these filters.</p>
            )}
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-muted-foreground/75" /> Stock count missing</span>
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-muted-foreground/40" /> POS deductions missing</span>
            </p>
          </div>
          <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-5">
            <div>
              <h2 className="text-base font-semibold">Which check is weakest</h2>
              <p className="text-xs text-muted-foreground">Days each check was done. Click a bar to show the days where it is missing.</p>
            </div>
            <CheckBars rows={checkRows} selected={gap} onPick={(k) => setGap((g) => (g === k ? "" : k))} label={`Days each check was done out of ${scoped.length}: ${checkRows.map((r) => `${CHECK_LABEL[r.key]} ${r.done}`).join(", ")}.`} />
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-success" /> Done every day</span>
              <span className="flex items-center gap-1.5"><i aria-hidden className="inline-block size-2.5 rounded-[3px] bg-warning" /> Missing on some days</span>
            </p>
            <p className="text-xs text-muted-foreground">
              A GRN was uploaded on <b className="font-semibold tabular-nums text-foreground">{nGrnDays.toLocaleString("en")}</b> of {scoped.length.toLocaleString("en")} outlet days. A GRN is a delivery record, so a day without one is a day with no delivery, not a gap.
            </p>
          </div>
        </section>
      </Card>

      <WeeklyCompliance span={span} />

      <Card className="gap-0 p-0 shadow-sm">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4 pb-3">
          <FilterSearch value={tq} onChange={setTq} placeholder="Search this table" />
          <FilterSelect boxed label="Stock count" value={tcount} onChange={setTcount} options={T_STATE} />
          <FilterSelect boxed label="GRN" value={tgrn} onChange={setTgrn} options={G_STATE} />
          <FilterSelect boxed label="POS deductions" value={tded} onChange={setTded} options={T_STATE} />
        </div>
        {tNarrowed ? (
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
            {tq ? <Chip label={`Search: “${tq.trim()}”`} onClear={() => setTq("")} /> : null}
            {tcount !== "all" ? <Chip label={`Stock count: ${T_STATE.find((o) => o.value === tcount)!.label}`} onClear={() => setTcount("all")} /> : null}
            {tgrn !== "all" ? <Chip label={`GRN: ${G_STATE.find((o) => o.value === tgrn)!.label}`} onClear={() => setTgrn("all")} /> : null}
            {tded !== "all" ? <Chip label={`POS deductions: ${T_STATE.find((o) => o.value === tded)!.label}`} onClear={() => setTded("all")} /> : null}
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearTable}>
              Clear all
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-4 py-3">
          <p aria-live="polite" className="text-sm">
            <span key={`${filtered.length}-${show}-${picked}`} className="animate-in fade-in duration-300">
              <b className="text-base font-semibold tabular-nums">
                {filtered.length.toLocaleString("en")} {filtered.length === 1 ? "outlet day" : "outlet days"}
              </b>
            </span>
            {show !== "all" ? <span className="text-muted-foreground"> · {SHOW_LABEL[show]}</span> : null}
            {picked !== "all" ? <span className="text-muted-foreground"> · {picked}</span> : null}
            {!isOpen(span) ? <span className="text-muted-foreground"> · {spanText(span)}</span> : null}
            {q ? <span className="text-muted-foreground"> · matching “{query.trim()}”</span> : null}
          </p>
          {narrowed ? (
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearEverything}>
              Clear filters
            </Button>
          ) : null}
        </div>
        <div className="overflow-x-auto px-2 pb-2">
          <Table className="min-w-[860px]">
            <TableHeader>
              <TableRow>
                <SortHead label="Outlet" sortKey="outlet" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                <SortHead label="Day" sortKey="date" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Stock count" sortKey="count" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="GRN" sortKey="grn" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="POS deductions" sortKey="ded" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Variance" sortKey="variance" sort={view.sort} onSort={view.toggleSort} className="text-center" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.rows.map((r) => (
                <TableRow
                  key={r.key}
                  className={cn(r.counted && "cursor-pointer")}
                  onClick={() => {
                    if (!r.counted) return;
                    setOutlet(r.ok);
                    router.push("/");
                  }}
                >
                  <TableCell className="pl-3">
                    <span className="font-bold">{r.outlet}</span>
                    {r.sample ? <span className="block text-xs text-muted-foreground">Sample data</span> : <span className="block text-xs text-muted-foreground">{r.missing ? `${r.missing} of 2 checks missing` : "Both checks done"}</span>}
                  </TableCell>
                  <TableCell className="text-center tabular-nums">{fmtD(r.date)}</TableCell>
                  <TableCell className="text-center">
                    <CheckStatus ok={r.counted} yes={`${r.nCounts} count${r.nCounts > 1 ? "s" : ""}`} no="Missing" tip={r.counted ? "Opening and closing stock counts were posted for this day." : "No stock count file for this day, so the variance cannot be worked out."} />
                  </TableCell>
                  <TableCell className="text-center">
                    <GrnCell has={r.grn} n={r.grns} />
                  </TableCell>
                  <TableCell className="text-center">
                    <CheckStatus ok={r.ded} yes="Present" no="Missing" tip={r.ded ? "Sales deducted stock through the POS." : "No POS deductions found. Upload the sales or movement file."} />
                  </TableCell>
                  <TableCell className={cn("text-right font-bold tabular-nums", r.counted && signTone(r.total))}>{r.counted ? RM(r.total) : "None"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {filtered.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="font-semibold">{rows.length ? "No days match these filters" : "No data loaded"}</p>
              {rows.length ? (
                <Button variant="outline" className="mt-4" onClick={clearEverything}>
                  Clear filters
                </Button>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">Upload the daily files on the Upload page to check counting and GRN.</p>
              )}
            </div>
          ) : null}
        </div>
        <TablePagination view={view} noun="outlet days" note="Each row is one outlet on one day. A missing count is where variance starts. A GRN is a delivery record, so a day without one is a day with no delivery. Select a day with a count to open that outlet." />
      </Card>
      <GrnCrossCheck span={span} />
    </>
  );
}
