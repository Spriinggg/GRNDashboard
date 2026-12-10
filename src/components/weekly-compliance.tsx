"use client";

// A week of compliance for every HQ outlet, laid out like the Singapore "outlet compliance" board: seven day columns,
// Sunday to Saturday, and one row per outlet. Each day shows five small squares, one per check (opening and closing stock
// count, goods received, opening and closing checklist). Click an outlet to open its five check rows with the detail.
// The week defaults to the one that holds today and steps back a week at a time to look at the past.
//
// The Malaysia files record only WHETHER each check was done, not the time it was done, so a check is done / not done /
// no file, without the "before 8:30" window scoring the Singapore board shows. Stock counts come from the day's openDoc and
// closeDoc, goods received from the day's GRNs, and the two checklists from the Treeams report (Completed = done).

import { CalendarDays, Check, ChevronLeft, ChevronRight, Minus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useData } from "@/components/data-provider";
import { FilterSearch } from "@/components/sales-ui";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
const CHECKS: { key: CheckKey; label: string; short: string }[] = [
  { key: "openCount", label: "Opening stock count", short: "Open count" },
  { key: "closeCount", label: "Closing stock count", short: "Close count" },
  { key: "grn", label: "Good receive (GRN)", short: "GRN" },
  { key: "openCl", label: "Opening checklist", short: "Open checklist" },
  { key: "closeCl", label: "Closing checklist", short: "Close checklist" },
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

// The words for one check on one day, for the hover card and for screen readers.
const cellText = (c: Cell) =>
  c.kind === "pass" ? "Done" : c.kind === "done" ? `Received${c.sub ? `, ${c.sub}` : ""}` : c.kind === "fail" ? `Not done${c.sub ? `, ${c.sub}` : ""}` : (c.sub ?? "No data");

// Done is a filled green square, not done a filled red one, and no file / no delivery / not yet an empty ring.
const DOT: Record<Cell["kind"], string> = { pass: "bg-success", done: "bg-success", fail: "bg-danger", none: "border border-muted-foreground/40" };

function Dots({ cells }: { cells: Record<CheckKey, Cell> }) {
  return (
    <span className="flex items-center justify-center gap-[3px]" aria-hidden>
      {CHECKS.map((c) => (
        <span key={c.key} className={cn("size-3 rounded-[3px]", DOT[cells[c.key].kind])} />
      ))}
    </span>
  );
}

// The opened view of one check on one day: an icon, and the reason underneath when there is one.
function DetailCell({ c }: { c: Cell }) {
  const Icon = c.kind === "fail" ? X : c.kind === "none" ? Minus : Check;
  const tone = c.kind === "fail" ? "text-danger" : c.kind === "none" ? "text-muted-foreground/60" : "text-success";
  return (
    <div className="flex flex-col items-center leading-tight">
      <Icon className={cn("size-4", tone)} aria-hidden />
      <span className="sr-only">{cellText(c)}</span>
      {c.sub ? (
        <span className="mt-0.5 text-[10px] whitespace-nowrap text-muted-foreground" aria-hidden>
          {c.sub}
        </span>
      ) : null}
    </div>
  );
}

// A calendar that jumps the board to the week of any day picked. The whole chosen week is shaded, since the board always shows
// Sunday to Saturday, and the day the page is on (its date filter, or today) is the one marked inside it. Days after the end of
// this week cannot be picked, because there is nothing to show yet.
function WeekPicker({ label, weekStart, weekEnd, markIso, min, max, onPick }: { label: string; weekStart: string; weekEnd: string; markIso: string; min: Date; max: Date; onPick: (iso: string) => void }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date | undefined>(undefined);
  const marked = markIso >= weekStart && markIso <= weekEnd ? markIso : "";
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setMonth(fromIso(marked || weekStart));
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label={`Pick a week from a calendar, showing ${label}`}
            className="gap-2 bg-card font-medium tabular-nums shadow-sm hover:bg-muted data-popup-open:bg-muted dark:bg-card dark:hover:bg-muted"
          />
        }
      >
        <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
        {label}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[20rem] max-w-[calc(100vw-2rem)] gap-3 p-4">
        <Calendar
          mode="single"
          selected={marked ? fromIso(marked) : undefined}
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
// start, if only a start is chosen), so the board follows the dates picked above, and the calendar marks that day. The
// ← / → / This week buttons still work; changing the filter again moves the board again. With no filter it opens on the
// week that holds today, as before.
export function WeeklyCompliance({ span }: { span?: DateSpan }) {
  const { store, checklist, ensureRange } = useData();
  const today = todayIso();
  const focusIso = span?.to || span?.from || "";
  const [weekStart, setWeekStart] = useState(() => sundayOf(focusIso || today));
  const [q, setQ] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  // Outlets the user has flipped open or shut. A board with a single outlet on show opens it by default, so flipping inverts that.
  const [flipped, setFlipped] = useState<Set<string>>(new Set());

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

  // One entry per outlet: its seven days of cells, and how many checks were not done this week.
  const grid = useMemo(
    () =>
      outlets.map((o) => {
        const cells = days.map((d) => cellsFor(dayByKey[o.key]?.[d], clByKey[o.key], d, today));
        const fails = cells.reduce((n, c) => n + CHECKS.filter((k) => c[k.key].kind === "fail").length, 0);
        return { ...o, days: cells, fails };
      }),
    [outlets, days, dayByKey, clByKey, today],
  );
  const shown = onlyIssues ? grid.filter((o) => o.fails > 0) : grid;
  const autoOpen = shown.length === 1;
  const isOpen = (key: string) => autoOpen !== flipped.has(key);
  const flip = (key: string) =>
    setFlipped((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const changeQ = (v: string) => {
    setQ(v);
    setFlipped(new Set());
  };
  const changeIssues = () => {
    setOnlyIssues((v) => !v);
    setFlipped(new Set());
  };

  const a = fromIso(days[0]);
  const b = fromIso(days[6]);
  const weekLabel = `${a.getDate()} ${a.getMonth() === b.getMonth() ? "" : MON[a.getMonth()] + " "}– ${b.getDate()} ${MON[b.getMonth()]} ${b.getFullYear()}`;
  const dayLabel = (iso: string) => {
    const d = fromIso(iso);
    return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
  };

  const leftOutlet = "sticky left-0 z-10 w-32 min-w-32 bg-card sm:w-44 sm:min-w-44";

  return (
    <Card className="gap-3 p-4 shadow-sm sm:p-6">
      <section aria-label="Weekly compliance">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Weekly compliance</h2>
            <p className="text-xs text-muted-foreground">Five daily checks for each outlet, Sunday to Saturday. Click an outlet to see the detail.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <FilterSearch value={q} onChange={changeQ} placeholder="Search outlet" />
            <Button variant="outline" size="sm" aria-pressed={onlyIssues} onClick={changeIssues} className={cn("bg-card shadow-sm dark:bg-card", onlyIssues && "border-primary bg-primary/10 text-primary dark:bg-primary/10")}>
              Issues only
            </Button>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" aria-label="Previous week" className="px-2" onClick={() => setWeekStart((w) => addDaysIso(w, -7))}>
                <ChevronLeft className="size-4" aria-hidden />
              </Button>
              <WeekPicker label={weekLabel} weekStart={weekStart} weekEnd={days[6]} markIso={focusIso || today} min={pickMin} max={pickMax} onPick={(iso) => setWeekStart(sundayOf(iso))} />
              <Button variant="outline" size="sm" aria-label="Next week" className="px-2" onClick={() => canNext && setWeekStart((w) => addDaysIso(w, 7))} disabled={!canNext}>
                <ChevronRight className="size-4" aria-hidden />
              </Button>
              {weekStart !== thisWeek ? (
                <Button variant="ghost" size="sm" onClick={() => setWeekStart(thisWeek)}>
                  This week
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="max-h-[75vh] overflow-auto rounded-lg border">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className={cn(leftOutlet, "top-0 z-30 border-b bg-muted px-3 py-2 text-left text-xs font-semibold")}>Outlet</th>
                {days.map((d) => {
                  const dt = fromIso(d);
                  const isToday = d === today;
                  return (
                    <th key={d} className={cn("sticky top-0 z-20 min-w-[5rem] border-b bg-muted px-2 py-2 text-center font-semibold", isToday && "bg-primary/10")}>
                      <div className="text-xs">{DOW[dt.getDay()]}</div>
                      <div className="text-[11px] font-normal text-muted-foreground tabular-nums">
                        {dt.getDate()} {MON[dt.getMonth()]}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map((o) => {
                const open = isOpen(o.key);
                return [
                  <tr key={o.key} className="group">
                    <td className={cn(leftOutlet, "border-b p-0")}>
                      <button
                        type="button"
                        onClick={() => flip(o.key)}
                        aria-expanded={open}
                        className="flex w-full items-center gap-1.5 px-3 py-2 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
                      >
                        <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{o.name}</span>
                          {o.fails > 0 ? <span className="block text-[11px] leading-tight text-danger tabular-nums">{o.fails} not done</span> : null}
                        </span>
                      </button>
                    </td>
                    {o.days.map((cells, di) => {
                      const isToday = days[di] === today;
                      const aria = `${o.name}, ${dayLabel(days[di])}. ${CHECKS.map((k) => `${k.label}: ${cellText(cells[k.key])}`).join("; ")}`;
                      return (
                        <td key={days[di]} className={cn("border-b p-0", isToday && "bg-primary/5")}>
                          <Tooltip>
                            <TooltipTrigger
                              render={<button type="button" onClick={() => flip(o.key)} aria-label={aria} className="block w-full px-1 py-2.5 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset" />}
                            >
                              <Dots cells={cells} />
                            </TooltipTrigger>
                            <TooltipContent side="top" className="flex-col items-stretch gap-1 py-2">
                              <div className="font-semibold">
                                {o.name} · {dayLabel(days[di])}
                              </div>
                              {CHECKS.map((k) => (
                                <div key={k.key} className="flex justify-between gap-4">
                                  <span className="opacity-70">{k.label}</span>
                                  <span className="text-right">{cellText(cells[k.key])}</span>
                                </div>
                              ))}
                            </TooltipContent>
                          </Tooltip>
                        </td>
                      );
                    })}
                  </tr>,
                  ...(open
                    ? CHECKS.map((chk, i) => {
                        const edge = i === CHECKS.length - 1 ? "border-b" : "";
                        return (
                          <tr key={o.key + chk.key} className="bg-muted/30">
                            <td className={cn(leftOutlet, "bg-muted/30 py-1.5 pr-2 pl-7 text-xs sm:pr-3 sm:pl-9 text-muted-foreground", edge)}>
                              {chk.label}
                            </td>
                            {o.days.map((cells, di) => (
                              <td key={days[di]} className={cn("px-1 py-1.5 text-center", edge, days[di] === today && "bg-primary/5")}>
                                <DetailCell c={cells[chk.key]} />
                              </td>
                            ))}
                          </tr>
                        );
                      })
                    : []),
                ];
              })}
            </tbody>
          </table>
          {shown.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">{grid.length > 0 && onlyIssues ? "No outlet has a check marked not done this week." : q.trim() ? `No outlet matches “${q.trim()}”.` : "No outlets to show."}</p>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-[3px] bg-success" aria-hidden /> Done
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-[3px] bg-danger" aria-hidden /> Not done
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-3 rounded-[3px] border border-muted-foreground/40" aria-hidden /> No file, no delivery, or not yet
          </span>
          <span className="basis-full sm:ml-auto sm:basis-auto">Squares, left to right: {CHECKS.map((c) => c.short).join(" · ")}</span>
        </div>
      </section>
    </Card>
  );
}
