"use client";

import { CircleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-provider";
import { useData } from "@/components/data-provider";
import { DateRangeFilter } from "@/components/date-range-filter";
import { FilterSearchSelect, FilterSelect } from "@/components/filter-select";
import { MatchTrend, OutletProgress, StatusProgress } from "@/components/grn-charts";
import { RobotProgressCard } from "@/components/robot-progress";
import { FilterSearch } from "@/components/sales-ui";
import { SortHead, TablePagination } from "@/components/table-parts";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useGrnChecks } from "@/hooks/use-grn-checks";
import { signTone } from "@/lib/calc";
import { datePresets, formatDate, fromIso, isOpen, spanText, type DateSpan } from "@/lib/date-span";
import type { GrnSort } from "@/lib/grn-check-db";
import { STATUS_LABEL, outletRolls, statusTip, totalsOf, trendOf, type GrnRow, type GrnStatus } from "@/lib/grn-check";
import { HQ } from "@/lib/hq-outlets";
import { reportError } from "@/lib/notify";
import { outletLocations } from "@/lib/outlet-locations";
import { todayIso } from "@/lib/today";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS: { value: GrnStatus | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "exact", label: STATUS_LABEL.exact },
  { value: "unit", label: STATUS_LABEL.unit },
  { value: "qty", label: STATUS_LABEL.qty },
  { value: "miss", label: STATUS_LABEL.miss },
  { value: "nomv", label: STATUS_LABEL.nomv },
  { value: "only", label: STATUS_LABEL.only },
];
const n = (x: number) => x.toLocaleString("en");
const num = (x: number) => (Math.round(x * 1000) / 1000).toLocaleString("en");

// The status: one word, with a short grey line under it. The marker slot has the same width on every row, so the words line up whether or not the
// status has a marker. Only a problem gets a marker: a red icon for not found, a yellow dot for the two to look at. Not found is red because the day
// has a movement and the item is not in it. A day with no movement is grey, because nothing has gone wrong. The full explanation is in the tooltip.
const STATUS_VIEW: Record<GrnStatus, { word: string; sub: string; tone: string }> = {
  exact: { word: "Matched", sub: "same quantity", tone: "font-medium text-success" },
  unit: { word: "Matched", sub: "in another unit", tone: "font-medium text-success" },
  qty: { word: "Quantity differs", sub: "same unit", tone: "font-medium" },
  miss: { word: "Not found", sub: "in the movement", tone: "font-medium text-danger" },
  nomv: { word: "Not checked yet", sub: "no movement uploaded", tone: "text-muted-foreground" },
  only: { word: "GRN not uploaded", sub: "in the movement only", tone: "font-medium" },
};
function StatusCell({ r }: { r: GrnRow }) {
  const v = STATUS_VIEW[r.status];
  const marker = r.status === "miss" ? <CircleAlert className="size-4 text-danger" /> : r.status === "qty" || r.status === "only" ? <i className="inline-block size-2.5 rounded-full bg-warning" /> : null;
  return (
    <Tip text={statusTip(r)} side="left">
      <button type="button" className="inline-flex items-start gap-2 rounded text-left whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span aria-hidden className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
          {marker}
        </span>
        <span className="flex flex-col leading-snug">
          <span className={cn("text-sm", v.tone)}>{v.word}</span>
          <span className="text-xs text-muted-foreground">{v.sub}</span>
        </span>
      </button>
    </Tip>
  );
}

// True once `flag` has been on for `ms`, so a read that takes a blink does not flash a loading card.
function useAfter(flag: boolean, ms: number) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!flag) {
      setOn(false);
      return;
    }
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [flag, ms]);
  return on;
}

// Every GRN item uploaded for the dates, matched to the system's recorded receiving by GRN number. The dates follow the filter at the head of the
// page, and can be changed here without touching it. A GRN is a delivery record, so a day without one is just a day without a delivery.
export function GrnCrossCheck({ span }: { span: DateSpan }) {
  const { bounds } = useData();
  const { isAdmin } = useAuth();
  const [own, setOwn] = useState<DateSpan | null>(null);
  const pageKey = `${span.from}|${span.to}`;
  useEffect(() => setOwn(null), [pageKey]); // the page's dates changed, so follow them again
  const dates = own ?? span;

  const [outlet, setOutlet] = useState("");
  const [status, setStatus] = useState<GrnStatus | "all">("all");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearch(typed), 300); // one request when typing stops, not one for every key
    return () => clearTimeout(t);
  }, [typed]);
  const [sort, setSort] = useState<GrnSort>(null);
  const toggleSort = (key: string) => setSort((s) => (!s || s.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));
  const [size, setSize] = useState(10);
  const resetKey = `${dates.from}|${dates.to}|${outlet}|${status}|${search}|${sort?.key}:${sort?.dir}|${size}`;
  const [at, setAt] = useState({ key: "", page: 1 });
  const pageNo = at.key === resetKey ? at.page : 1;

  const data = useGrnChecks({ span: dates, outlet, status, search, sort, page: pageNo, size });

  const scoped = useMemo(() => (outlet ? data.daily.filter((d) => d.outlet_key === outlet) : data.daily), [data.daily, outlet]);
  const totals = useMemo(() => totalsOf(scoped), [scoped]);
  const trend = useMemo(() => trendOf(scoped), [scoped]);
  const outlets = useMemo(() => outletRolls(data.daily), [data.daily]);
  // Every HQ outlet, not only the ones with a GRN in the dates, so an outlet can be picked first and its GRN dates read off the date picker.
  const allOutlets = useMemo(() => {
    const seen = new Set<string>();
    const list: { value: string; label: string }[] = [];
    for (const l of outletLocations) {
      const c = HQ.check(l.name);
      if (!c.ok || seen.has(c.key)) continue;
      seen.add(c.key);
      list.push({ value: c.key, label: c.name });
    }
    return list.sort((a, b) => a.label.localeCompare(b.label));
  }, []);
  const outletOptions = useMemo(() => [{ value: "", label: "All outlets" }, ...allOutlets], [allOutlets]);
  const outletName = allOutlets.find((o) => o.value === outlet)?.label ?? "";

  const min = bounds ? fromIso(bounds.min) : new Date(2026, 0, 1);
  const max = fromIso(todayIso());
  const presets = useMemo(() => datePresets(), []);
  const narrowed = outlet !== "" || status !== "all" || typed.trim() !== "";
  const clear = () => {
    setOutlet("");
    setStatus("all");
    setTyped("");
  };

  const pageCount = Math.max(1, Math.ceil(data.total / size));
  const view = {
    total: data.total,
    page: Math.min(pageNo, pageCount),
    pageCount,
    size,
    from: data.total === 0 ? 0 : (pageNo - 1) * size + 1,
    to: Math.min(pageNo * size, data.total),
    setPage: (p: number) => setAt({ key: resetKey, page: p }),
    setSize: (s: number) => setSize(s),
  };

  const [building, setBuilding] = useState<{ done: number; total: number } | null>(null);
  const build = async () => {
    setBuilding({ done: 0, total: 0 });
    try {
      await data.build((done, total) => setBuilding({ done, total }));
      toast.success("GRN checks built", { description: "The saved days are matched and stored, so this card now loads quickly." });
    } catch (e) {
      reportError(e, { what: "build the GRN checks", dialog: true });
    } finally {
      setBuilding(null);
    }
  };

  // The dancing robot: over the card while the GRN checks are read, and over the whole page while they are built, like the Upload page.
  const showReading = useAfter(!!data.progress && !building, 350);
  const reading = showReading ? data.progress : null;
  const hasData = data.daily.length > 0;
  const empty = !data.loading && data.mode !== null && !data.needsBuild && !hasData;
  return (
    <section aria-labelledby="grn-check" className="space-y-3">
      <div>
        <h2 id="grn-check" className="font-display text-xl font-bold">
          GRN cross-check
        </h2>
        <p className="text-sm text-muted-foreground">
          Every GRN item uploaded for the dates, matched to the system’s recorded receiving by GRN number. A GRN is a delivery record, so a day without one is just a day with no delivery.
        </p>
      </div>
      <Card className="relative gap-0 overflow-hidden py-0 shadow-sm">
        {reading ? (
          <div role="status" aria-live="polite" aria-busy="true" className="absolute inset-0 z-20 flex items-start justify-center bg-card/80 p-4 pt-12">
            <RobotProgressCard frac={reading.frac} title="Loading GRN checks" line={reading.line} />
          </div>
        ) : null}
        {building ? (
          <div role="status" aria-live="polite" aria-busy="true" className="fixed inset-0 z-50 grid place-items-center bg-foreground/45 p-4">
            <RobotProgressCard
              frac={building.total ? building.done / building.total : null}
              title="Building GRN checks"
              line={building.total ? `${n(building.done)} of ${n(building.total)} days` : "Finding the saved days"}
              note="Please keep this page open."
            />
          </div>
        ) : null}
        {data.needsBuild ? (
          <div className="flex flex-col items-start gap-3 p-6">
            <p className="font-medium">The GRN checks have not been built for the saved days yet.</p>
            <p className="max-w-prose text-sm text-muted-foreground">
              This is a one-time step. It reads the saved days that have a GRN, matches each item to the Stock Movement, and stores the result, so this card loads quickly from then on. New uploads are added automatically.
            </p>
            {isAdmin ? (
              <Button onClick={() => void build()} disabled={!!building}>
                {building ? (building.total ? `Building, ${n(building.done)} of ${n(building.total)} days` : "Building…") : "Build GRN checks"}
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">Ask an admin to build it.</p>
            )}
          </div>
        ) : (
          <>
            {hasData ? (
              <>
                <div className="grid divide-y lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:divide-x lg:divide-y-0">
                  <div className="p-6">
                    <StatusProgress t={totals} />
                  </div>
                  <div className="p-6">
                    <MatchTrend points={trend} />
                  </div>
                </div>
                {outlets.length > 1 ? (
                  <div className="border-t p-6">
                    <OutletProgress rows={outlets} selected={outlet} onPick={setOutlet} />
                  </div>
                ) : null}
              </>
            ) : null}

            {/* The outlet and the dates sit in the table's own toolbar, with its search and filter. */}
            <div className={cn("flex flex-wrap items-center gap-2 px-4 pt-4 pb-3", hasData && "border-t")} role="group" aria-label="Filters for the GRN cross-check">
              <FilterSearchSelect label="Outlet" value={outlet} onChange={setOutlet} options={outletOptions} searchPlaceholder="Search outlets" />
              <DateRangeFilter
                label="Dates"
                value={dates}
                onChange={setOwn}
                min={min}
                max={max}
                presets={presets}
                hideTime
                marked={data.dates}
                markedLabel={outletName ? `Date with a GRN for ${outletName}` : "Date with a GRN, any outlet"}
              />
              <FilterSearch value={typed} onChange={setTyped} placeholder="Search item or GRN" />
              <FilterSelect boxed label="Status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3 text-xs text-muted-foreground">
              <p aria-live="polite" className="tabular-nums">
                {n(data.total)} {data.total === 1 ? "item" : "items"} · {outletName || "all outlets"} · {isOpen(dates) ? "all dates" : spanText(dates)}
                {status !== "all" ? ` · ${STATUS_LABEL[status].toLowerCase()}` : ""}
                {search.trim() ? ` · matching “${search.trim()}”` : ""}
                {own ? " · dates set here" : ""}
              </p>
              <div className="flex items-center gap-1">
                {own ? (
                  <Button variant="ghost" size="sm" onClick={() => setOwn(null)}>
                    Use the page dates
                  </Button>
                ) : null}
                {narrowed ? (
                  <Button variant="ghost" size="sm" onClick={clear}>
                    Clear filters
                  </Button>
                ) : null}
              </div>
            </div>
            {isAdmin && data.mode === "days" ? (
              <p className="px-4 pb-3 text-xs text-muted-foreground">
                The grn_check table is not set up yet, so this card reads the full days, which is slower. Run supabase/migrations/20261209_create_grn_check.sql to make it fast.
              </p>
            ) : null}

            <Table aria-busy={data.loading}>
              <TableHeader>
                <TableRow>
                  <SortHead label="Date" sortKey="date" sort={sort} onSort={toggleSort} />
                  <SortHead label="Outlet" sortKey="outlet" sort={sort} onSort={toggleSort} />
                  <SortHead label="GRN" sortKey="grn" sort={sort} onSort={toggleSort} />
                  <SortHead label="Item" sortKey="item" sort={sort} onSort={toggleSort} />
                  <SortHead label="GRN qty" sortKey="qty" sort={sort} onSort={toggleSort} className="text-right" />
                  <TableHead className="text-right">System IN</TableHead>
                  <TableHead className="min-w-52">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className={cn(data.loading && "opacity-60")}>
                {data.rows.map((r) => {
                  const diff = r.status === "qty" && r.in_qty !== null ? r.in_qty - r.qty : null;
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap tabular-nums">{r.date_iso ? formatDate(r.date_iso) : r.date}</TableCell>
                      <TableCell className="whitespace-nowrap">{r.outlet}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{r.grn_no}</TableCell>
                      <TableCell>
                        <div className="font-medium">{r.code}</div>
                        <div className="text-xs text-muted-foreground">{r.descr.slice(0, 48)}</div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {r.status === "only" ? <span className="text-muted-foreground">—</span> : `${num(r.qty)} ${r.uom}`}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {r.in_qty === null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <>
                            {num(r.in_qty)} {r.in_uom}
                            {diff !== null ? <div className={cn("text-xs", signTone(diff))}>{diff > 0 ? "+" : "−"}{num(Math.abs(diff))}</div> : null}
                          </>
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusCell r={r} />
                      </TableCell>
                    </TableRow>
                  );
                })}
                {data.total === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                      {data.loading
                        ? "Loading GRN items…"
                        : empty
                          ? "No GRN was uploaded in these dates. Change the dates above to look at another period."
                          : "No item matches these filters."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
            <TablePagination view={view} noun="items" />
          </>
        )}
      </Card>
    </section>
  );
}
