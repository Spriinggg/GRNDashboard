"use client";

// A week of compliance for every HQ outlet, laid out like the Singapore "outlet compliance" board: one outlet has five
// check rows (opening and closing stock count, goods received, opening and closing checklist) and seven day columns,
// Sunday to Saturday. The week defaults to the one that holds today and steps back a week at a time to look at the past.
//
// The Malaysia files record only WHETHER each check was done, not the time it was done, so a cell is PASS / FAILED / DONE
// / — , without the "before 8:30" window scoring the Singapore board shows. Stock counts come from the day's openDoc and
// closeDoc, goods received from the day's GRNs, and the two checklists from the Treeams report (Completed = done).

import { CalendarDays } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useData } from "@/components/data-provider";
import { FilterSearch } from "@/components/sales-ui";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toIsoDate } from "@/lib/calc";
import { fromIso, toIso, type DateSpan } from "@/lib/date-span";
import { HQ } from "@/lib/hq-outlets";
import { outletLocations } from "@/lib/outlet-locations";
import { addDaysIso, todayIso } from "@/lib/today";
import type { Day } from "@/lib/types";
import { cn } from "@/lib/utils";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// The Sunday that opens the week a date falls in.
const sundayOf = (iso: string) => addDaysIso(iso, -fromIso(iso).getDay());

type CheckKey = "openCount" | "closeCount" | "grn" | "openCl" | "closeCl";
const CHECKS: { key: CheckKey; label: string }[] = [
  { key: "openCount", label: "Opening stock count" },
  { key: "closeCount", label: "Closing stock count" },
  { key: "grn", label: "Good receive (GRN)" },
  { key: "openCl", label: "Opening checklist" },
  { key: "closeCl", label: "Closing checklist" },
];

type Cell = { kind: "pass" | "fail" | "done" | "none"; label: string; sub?: string };
const none = (sub?: string): Cell => ({ kind: "none", label: "—", sub });

// One outlet's two checklists: the day→status map and the latest day the report reached (so a day past that is "not in the
// export yet", not a fail). Undefined fields mean the outlet has no checklist report at all.
type ClEntry = { open?: Record<string, string>; close?: Record<string, string>; openMax?: string; closeMax?: string };

// The five cells for one outlet on one day.
function cellsFor(day: Day | undefined, cl: ClEntry | undefined, iso: string, today: string): Record<CheckKey, Cell> {
  const future = iso > today;
  const hasDay = !!day;
  const count = (doc: string | undefined): Cell => (future ? none("not yet") : !hasDay ? none("no file") : doc ? { kind: "pass", label: "PASS" } : { kind: "fail", label: "FAILED", sub: "not counted" });
  const grn = (): Cell => {
    if (future) return none("not yet");
    if (!hasDay) return none("no file");
    const n = day!.grns?.length ?? 0;
    return n > 0 ? { kind: "done", label: "DONE", sub: `${n} GRN` } : none("no delivery");
  };
  const checklist = (map: Record<string, string> | undefined, max: string | undefined): Cell => {
    if (future) return none("not yet");
    if (!map || !max) return none("no report");
    if (iso > max) return none("not in export yet"); // the report has not reached this day
    const st = map[iso];
    if (st === "C") return { kind: "pass", label: "PASS" };
    if (st === "P") return { kind: "fail", label: "FAILED", sub: "in progress" };
    if (st === "O") return { kind: "fail", label: "FAILED", sub: "open" };
    if (st === "X") return { kind: "fail", label: "FAILED", sub: "closed, not done" };
    return { kind: "fail", label: "FAILED", sub: "not submitted" };
  };
  return { openCount: count(day?.openDoc), closeCount: count(day?.closeDoc), grn: grn(), openCl: checklist(cl?.open, cl?.openMax), closeCl: checklist(cl?.close, cl?.closeMax) };
}

function CellView({ c }: { c: Cell }) {
  const tone = c.kind === "pass" || c.kind === "done" ? "text-success" : c.kind === "fail" ? "text-danger" : "text-muted-foreground/60";
  return (
    <div className="flex flex-col items-center leading-tight">
      <span className={cn("text-xs font-bold", tone)}>{c.label}</span>
      {c.sub ? <span className="mt-0.5 text-[10px] whitespace-nowrap text-muted-foreground">{c.sub}</span> : null}
    </div>
  );
}

// A calendar that jumps the board to the week of any day picked. The whole chosen week is shaded, since the board always shows
// Sunday to Saturday. Days after the end of this week cannot be picked, because there is nothing to show yet.
function WeekPicker({ weekStart, weekEnd, min, max, onPick }: { weekStart: string; weekEnd: string; min: Date; max: Date; onPick: (iso: string) => void }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date | undefined>(undefined);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setMonth(fromIso(weekStart));
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label="Pick a week from a calendar"
            className="gap-2 bg-card font-medium shadow-sm hover:bg-muted data-popup-open:bg-muted dark:bg-card dark:hover:bg-muted"
          />
        }
      >
        <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
        Pick week
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[20rem] max-w-[calc(100vw-2rem)] gap-3 p-4">
        <Calendar
          mode="single"
          selected={fromIso(weekStart)}
          onSelect={(d) => {
            if (!d) return;
            onPick(toIso(d));
            setOpen(false);
          }}
          month={month}
          onMonthChange={setMonth}
          captionLayout="dropdown"
          startMonth={min}
          endMonth={max}
          disabled={(d) => d > max}
          modifiers={{ inWeek: (d) => toIso(d) >= weekStart && toIso(d) <= weekEnd }}
          modifiersClassNames={{ inWeek: "bg-muted font-semibold" }}
          weekStartsOn={0}
          showOutsideDays={false}
          className="w-full p-0 [--cell-size:--spacing(9)] pointer-coarse:[--cell-size:--spacing(10)]"
          classNames={{ root: "w-full" }}
        />
        <p className="text-xs text-muted-foreground">Pick any day. The board shows that day’s week, Sunday to Saturday.</p>
      </PopoverContent>
    </Popover>
  );
}

// `span` is the page's date filter. When it is set, the board jumps to the week that holds the end of that range (or its
// start, if only a start is chosen), so the board follows the dates picked above. The ← / → / This week buttons still work;
// changing the filter again moves the board again. With no filter it opens on the week that holds today, as before.
export function WeeklyCompliance({ span }: { span?: DateSpan }) {
  const { store, checklist, ensureRange } = useData();
  const today = todayIso();
  const focusIso = span?.to || span?.from || "";
  const [weekStart, setWeekStart] = useState(() => sundayOf(focusIso || today));
  const [q, setQ] = useState("");

  // Follow the page's date filter: move to its week whenever it changes, and back to today's week when it is cleared.
  useEffect(() => {
    setWeekStart(sundayOf(focusIso || today));
  }, [focusIso, today]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i)), [weekStart]);
  // The chosen week's full days are read so openDoc/closeDoc/grns are in the store (the summary does not carry them).
  useEffect(() => {
    void ensureRange({ from: days[0], to: days[6] });
  }, [ensureRange, days]);

  const thisWeek = sundayOf(today);
  const canNext = weekStart < thisWeek;
  // The calendar reaches from the earliest saved day (or the week on show, if earlier) to the end of this week.
  const pickMin = useMemo(() => {
    let lo = weekStart;
    for (const k of Object.keys(store)) {
      const iso = toIsoDate(store[k].date);
      if (iso && iso < lo) lo = iso;
    }
    return fromIso(lo);
  }, [store, weekStart]);
  const pickMax = fromIso(addDaysIso(thisWeek, 6));

  // The days of this week that are in the store, by outlet key then by iso date.
  const dayByKey = useMemo(() => {
    const set = new Set(days);
    const m: Record<string, Record<string, Day>> = {};
    for (const key of Object.keys(store)) {
      const d = store[key];
      const iso = toIsoDate(d.date);
      if (!iso || !set.has(iso)) continue;
      const c = HQ.check(d.outlet);
      if (!c.ok) continue;
      (m[c.key] = m[c.key] || {})[iso] = d;
    }
    return m;
  }, [store, days]);

  // Each outlet's opening and closing checklist day→status maps, with the latest day each report reached, keyed the same way.
  const clByKey = useMemo(() => {
    const maxKey = (o: Record<string, string> | undefined) => (o ? Object.keys(o).reduce((a, b) => (a > b ? a : b), "") : "");
    const m: Record<string, ClEntry> = {};
    for (const net of Object.keys(checklist)) {
      const c = HQ.check(net);
      if (!c.ok) continue;
      const secs = checklist[net];
      const open = secs["Opening"]?.days;
      const close = secs["Closing"]?.days;
      m[c.key] = { open, close, openMax: maxKey(open), closeMax: maxKey(close) };
    }
    return m;
  }, [checklist]);

  const outlets = useMemo(() => {
    const seen = new Set<string>();
    const list: { key: string; name: string }[] = [];
    for (const l of outletLocations) {
      const c = HQ.check(l.name);
      if (!c.ok || seen.has(c.key)) continue;
      seen.add(c.key);
      list.push({ key: c.key, name: c.name });
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((o) => o.name.toLowerCase().includes(needle)) : list;
  }, [q]);

  const grid = useMemo(
    () => outlets.map((o) => ({ ...o, days: days.map((d) => cellsFor(dayByKey[o.key]?.[d], clByKey[o.key], d, today)) })),
    [outlets, days, dayByKey, clByKey, today],
  );

  const a = fromIso(days[0]);
  const b = fromIso(days[6]);
  const weekLabel = `${a.getDate()} ${MON[a.getMonth()]} – ${b.getDate()} ${MON[b.getMonth()]} ${b.getFullYear()}`;

  const leftOutlet = "sticky left-0 z-10 w-36 min-w-36 bg-card";
  const leftCheck = "sticky left-36 z-10 w-40 min-w-40 bg-card";

  return (
    <Card className="gap-3 p-6 shadow-sm">
      <section aria-label="Weekly compliance">
        <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Weekly compliance</h2>
            <p className="text-xs text-muted-foreground">Did each outlet count, receive goods and submit its checklists, day by day? One week at a time, Sunday to Saturday. Scroll across for the days and down for more outlets.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FilterSearch value={q} onChange={setQ} placeholder="Search outlet" />
            <div className="flex items-center gap-1">
              <WeekPicker weekStart={weekStart} weekEnd={days[6]} min={pickMin} max={pickMax} onPick={(iso) => setWeekStart(sundayOf(iso))} />
              <Button variant="outline" size="sm" aria-label="Previous week" onClick={() => setWeekStart((w) => addDaysIso(w, -7))}>
                ←
              </Button>
              <Button variant="outline" size="sm" onClick={() => setWeekStart(thisWeek)} disabled={weekStart === thisWeek}>
                This week
              </Button>
              <Button variant="outline" size="sm" aria-label="Next week" onClick={() => canNext && setWeekStart((w) => addDaysIso(w, 7))} disabled={!canNext}>
                →
              </Button>
            </div>
          </div>
        </div>
        <p className="mb-3 text-sm font-medium tabular-nums">{weekLabel}</p>

        <div className="max-h-[70vh] overflow-auto rounded-lg border">
          <table className="border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className={cn(leftOutlet, "top-0 z-30 border-r border-b bg-muted px-3 py-2 text-left font-semibold")}>Outlet</th>
                <th className={cn(leftCheck, "top-0 z-30 border-r border-b bg-muted px-3 py-2 text-left font-semibold")}>Check</th>
                {days.map((d) => {
                  const dt = fromIso(d);
                  const isToday = d === today;
                  return (
                    <th key={d} className={cn("sticky top-0 z-20 min-w-24 border-r border-b bg-muted px-3 py-2 text-center font-semibold", isToday && "bg-primary/10")}>
                      <div>{DOW[dt.getDay()]}</div>
                      <div className="text-xs font-normal text-muted-foreground tabular-nums">
                        {dt.getDate()} {MON[dt.getMonth()]}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {grid.map((o) =>
                CHECKS.map((chk, i) => {
                  const last = i === CHECKS.length - 1;
                  const edge = last ? "border-b-2" : "border-b";
                  return (
                    <tr key={o.key + chk.key}>
                      {i === 0 ? (
                        <td rowSpan={CHECKS.length} className={cn(leftOutlet, "border-r border-b-2 px-3 py-2 align-top font-semibold")}>
                          {o.name}
                        </td>
                      ) : null}
                      <td className={cn(leftCheck, edge, "border-r px-3 py-2 text-muted-foreground")}>{chk.label}</td>
                      {o.days.map((cells, di) => {
                        const isToday = days[di] === today;
                        return (
                          <td key={days[di]} className={cn(edge, "border-r px-2 py-2 text-center", isToday && "bg-primary/5")}>
                            <CellView c={cells[chk.key]} />
                          </td>
                        );
                      })}
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
          {outlets.length === 0 ? <p className="px-4 py-10 text-center text-sm text-muted-foreground">No outlet matches “{q.trim()}”.</p> : null}
        </div>

        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <b className="text-success">PASS</b> done
          </span>
          <span className="flex items-center gap-1.5">
            <b className="text-success">DONE</b> goods received
          </span>
          <span className="flex items-center gap-1.5">
            <b className="text-danger">FAILED</b> not done
          </span>
          <span className="flex items-center gap-1.5">
            <b className="text-muted-foreground/60">—</b> no file, no delivery, or not yet
          </span>
        </p>
      </section>
    </Card>
  );
}
