"use client";

import { useMemo, useState } from "react";
import { EventText, Initial, clock } from "@/components/anomaly-case-parts";
import { DateRangeFilter } from "@/components/date-range-filter";
import { FilterSelect } from "@/components/filter-select";
import { FilterSearch } from "@/components/sales-ui";
import { TablePagination } from "@/components/table-parts";
import { Button } from "@/components/ui/button";
import { useTableView } from "@/hooks/use-table-view";
import { CAUSE_LABEL, eventVerb } from "@/lib/anomaly-cases";
import type { LogEntry } from "@/lib/anomaly-cases";
import { NO_SPAN, formatDate, fromIso, inFilter, isOpen, toIso } from "@/lib/date-span";
import type { DateSpan } from "@/lib/date-span";
import { addDaysIso, todayIso } from "@/lib/today";

const ANY = "__any__";
const dayOf = (at: string) => toIso(new Date(at)); // the day on this computer's clock, not the UTC day
const count = <T,>(list: T[], of: (x: T) => string) => [...list.reduce((m, x) => m.set(of(x), (m.get(of(x)) ?? 0) + 1), new Map<string, number>())].sort((a, b) => a[0].localeCompare(b[0]));

// Every follow-up that was saved, newest first under the day it was saved. It has its own filters: its dates are when someone worked on a count,
// not when the stock was counted, so the dates at the head of the page do not narrow it.
export function AnomalyLog({ log, onOpen }: { log: LogEntry[]; onOpen: (e: LogEntry) => void }) {
  const [q, setQ] = useState("");
  const [by, setBy] = useState(ANY);
  const [outlet, setOutlet] = useState(ANY);
  const [span, setSpan] = useState<DateSpan>(NO_SPAN);
  const needle = q.trim().toLowerCase();
  const rows = useMemo(
    () =>
      log.filter(
        (e) =>
          (by === ANY || e.by === by) &&
          (outlet === ANY || e.about.outlet === outlet) &&
          inFilter(dayOf(e.at), span, "all") &&
          (!needle || `${e.by} ${eventVerb(e)} ${e.cause ? CAUSE_LABEL[e.cause] : ""} ${e.note} ${e.about.item} ${e.about.outlet}`.toLowerCase().includes(needle)),
      ),
    [log, by, outlet, span, needle],
  );
  const view = useTableView(rows, { pageSize: 10, resetKey: `${q}|${by}|${outlet}|${span.from}|${span.to}` });
  const narrowed = !!needle || by !== ANY || outlet !== ANY || !isOpen(span);
  const clear = () => {
    setQ("");
    setBy(ANY);
    setOutlet(ANY);
    setSpan(NO_SPAN);
  };

  if (!log.length) {
    return (
      <div className="border-t px-4 py-14 text-center">
        <p className="font-semibold">Nothing in the log yet</p>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Open a flagged count and save a follow-up. Who did it, when and what they found is listed here.</p>
      </div>
    );
  }

  const today = todayIso();
  const dayName = (iso: string) => (iso === today ? "Today" : iso === addDaysIso(today, -1) ? "Yesterday" : formatDate(iso));
  const days: { iso: string; list: LogEntry[] }[] = [];
  for (const e of view.rows) {
    const iso = dayOf(e.at);
    if (days[days.length - 1]?.iso !== iso) days.push({ iso, list: [] });
    days[days.length - 1].list.push(e);
  }

  return (
    <>
      <div role="search" aria-label="Filter the activity log" className="flex flex-wrap items-center gap-2 border-y px-4 py-3">
        <FilterSearch value={q} onChange={setQ} placeholder="Search the log" />
        <FilterSelect boxed label="Person" value={by} onChange={setBy} options={[{ value: ANY, label: "Everyone" }, ...count(log, (e) => e.by).map(([v, n]) => ({ value: v, label: v, meta: String(n) }))]} />
        <FilterSelect boxed label="Outlet" value={outlet} onChange={setOutlet} options={[{ value: ANY, label: "All outlets" }, ...count(log, (e) => e.about.outlet).map(([v, n]) => ({ value: v, label: v, meta: String(n) }))]} />
        <DateRangeFilter label="Saved on" value={span} onChange={setSpan} min={fromIso(dayOf(log[log.length - 1].at))} max={fromIso(today)} hideTime />
        <p role="status" aria-live="polite" className="ml-auto text-xs text-muted-foreground tabular-nums">
          {narrowed ? `${rows.length} of ${log.length} updates` : `${log.length} ${log.length === 1 ? "update" : "updates"}`}
        </p>
        {narrowed ? <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clear}>Clear filters</Button> : null}
      </div>
      {days.map((d) => (
        <section key={d.iso} aria-label={dayName(d.iso)} className="px-2 pt-4 last-of-type:pb-3">
          <h3 className="px-2 pb-1 text-sm font-semibold">{dayName(d.iso)}</h3>
          <ol>
            {d.list.map((e, i) => (
              <li key={e.id} className="relative">
                {i < d.list.length - 1 ? <span aria-hidden className="absolute top-11 -bottom-3 left-6 z-10 w-px bg-border" /> : null}
                <button type="button" onClick={() => onOpen(e)} className="flex w-full items-start gap-3 rounded-lg px-2 py-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                  <Initial name={e.by} />
                  <span className="min-w-0 flex-1 pt-1.5">
                    <EventText entry={e} />
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{e.about.item}</span>, {e.about.outlet} · counted {formatDate(e.about.iso)}
                    </span>
                  </span>
                  <time dateTime={e.at} className="shrink-0 pt-1.5 text-xs text-muted-foreground tabular-nums">{clock(e.at)}</time>
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {!rows.length ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">No update matches these filters.</p> : null}
      <TablePagination view={view} noun="updates" note="Click an update to open its count." />
    </>
  );
}
