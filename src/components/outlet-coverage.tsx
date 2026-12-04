"use client";

import { CircleCheck, Clock, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { FilterSelect } from "@/components/filter-select";
import type { SelectOption } from "@/components/filter-select";
import { FilterSearch } from "@/components/sales-ui";
import { StatusIndicator } from "@/components/status-indicator";
import type { Tone } from "@/components/status-indicator";
import { SortHead, TablePagination } from "@/components/table-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { useTableView } from "@/hooks/use-table-view";
import type { CoverageRow, CoverageStatus } from "@/lib/coverage";
import { formatDate } from "@/lib/date-span";

// Counted is calm (green text, no icon drawn). No stock count needs attention (yellow icon, normal text). Waiting is neutral grey.
const STATUS: Record<CoverageStatus, { label: string; rank: number; tone: Tone; icon: typeof CircleCheck }> = {
  "no-count": { label: "No stock count", rank: 0, tone: "warning", icon: TriangleAlert },
  waiting: { label: "Waiting for upload", rank: 1, tone: "muted", icon: Clock },
  counted: { label: "Counted", rank: 2, tone: "success", icon: CircleCheck },
};
type StatusFilter = "all" | CoverageStatus;

// Every HQ outlet in one list, so an outlet that has not uploaded a stock count is shown as such and is not simply missing from the page.
// The list can be searched and narrowed by status and by area (the state the outlet is in).
export function OutletCoverage({ rows, periodLabel }: { rows: CoverageRow[]; periodLabel: string }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [area, setArea] = useState("all");

  const n = (s: CoverageStatus) => rows.filter((r) => r.status === s).length;
  const needle = q.trim().toLowerCase();
  const shown = useMemo(
    () =>
      rows.filter(
        (r) =>
          (status === "all" || r.status === status) &&
          (area === "all" || r.area === area) &&
          (!needle || `${r.name} ${r.area} ${STATUS[r.status].label}`.toLowerCase().includes(needle)),
      ),
    [rows, status, area, needle],
  );
  const narrowed = status !== "all" || area !== "all" || q !== "";
  const clear = () => {
    setQ("");
    setStatus("all");
    setArea("all");
  };

  const statusOptions: SelectOption<StatusFilter>[] = [
    { value: "all", label: "All statuses", meta: String(rows.length) },
    ...(["no-count", "waiting", "counted"] as CoverageStatus[]).map((s) => ({ value: s, label: STATUS[s].label, meta: String(n(s)) })),
  ];
  const areaOptions: SelectOption<string>[] = [
    { value: "all", label: "All areas", meta: String(rows.length) },
    ...[...new Set(rows.map((r) => r.area))].sort().map((a) => ({ value: a, label: a, meta: String(rows.filter((r) => r.area === a).length) })),
  ];

  const view = useTableView(shown, {
    pageSize: 10,
    resetKey: `${rows.length}|${n("counted")}|${n("no-count")}|${q}|${status}|${area}`,
    sorts: { name: (r) => r.name, status: (r) => STATUS[r.status].rank, counted: (r) => r.counted, days: (r) => r.days, last: (r) => r.lastCount },
  });

  return (
    <Card className="gap-0 p-0 shadow-sm">
      <section aria-labelledby="coverage-title" className="flex flex-col gap-1 px-4 pt-5 pb-3 sm:px-6">
        <h2 id="coverage-title" className="text-base font-semibold">
          Stock count by outlet
        </h2>
        <p className="text-sm text-muted-foreground tabular-nums">
          All {rows.length} HQ outlets, {periodLabel}: {n("counted")} counted · {n("no-count")} with no stock count{n("waiting") ? ` · ${n("waiting")} waiting for upload` : ""}.
        </p>
      </section>

      <div role="search" aria-label="Filter the outlets" className="flex flex-wrap items-center gap-2 border-y px-4 py-3 sm:px-6">
        <FilterSearch value={q} onChange={setQ} placeholder="Search an outlet or area" />
        <FilterSelect boxed label="Status" value={status} onChange={setStatus} options={statusOptions} />
        <FilterSelect boxed label="Area" value={area} onChange={setArea} options={areaOptions} />
        {narrowed ? (
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clear}>
            Clear
          </Button>
        ) : null}
        <p role="status" aria-live="polite" className="ml-auto text-xs text-muted-foreground tabular-nums">
          {narrowed ? `${shown.length} of ${rows.length} outlets` : `${rows.length} outlets`}
        </p>
      </div>

      <div className="overflow-x-auto px-2 pb-2">
        <Table className="min-w-[620px]">
          <TableHeader>
            <TableRow>
              <SortHead label="Outlet" sortKey="name" sort={view.sort} onSort={view.toggleSort} className="text-left" />
              <SortHead label="Status" sortKey="status" sort={view.sort} onSort={view.toggleSort} className="text-left" />
              <SortHead label="Days counted" sortKey="counted" sort={view.sort} onSort={view.toggleSort} className="text-right" />
              <SortHead label="Days loaded" sortKey="days" sort={view.sort} onSort={view.toggleSort} className="text-right" />
              <SortHead label="Last count" sortKey="last" sort={view.sort} onSort={view.toggleSort} className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {view.rows.map((r) => (
              <TableRow key={r.name}>
                <TableCell className="pl-3 font-medium">
                  {r.name}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">{r.area}</span>
                </TableCell>
                <TableCell>
                  <StatusIndicator icon={STATUS[r.status].icon} tone={STATUS[r.status].tone}>
                    {STATUS[r.status].label}
                  </StatusIndicator>
                </TableCell>
                <TableCell className="text-right tabular-nums">{r.counted}</TableCell>
                <TableCell className="text-right tabular-nums">{r.days}</TableCell>
                <TableCell className="pr-3 text-right tabular-nums">{r.lastCount ? formatDate(r.lastCount) : "–"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!shown.length ? (
          <div className="px-4 py-10 text-center">
            <p className="font-semibold">No outlet matches these filters</p>
            <Button variant="outline" className="mt-3" onClick={clear}>
              Clear filters
            </Button>
          </div>
        ) : null}
      </div>
      <TablePagination view={view} noun="outlets" note="Last count is the latest day with a stock count in any dates. Waiting for upload: this outlet's files come from another system and are added later." />
    </Card>
  );
}
