"use client";

import { CalendarDays, Clock } from "lucide-react";
import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { useTimeRange } from "@/components/time-range-provider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NO_SPAN, dowText, fromIso, formatDate, isOpen, spanText, toIso, type DateSpan, type Dow } from "@/lib/date-span";
import { FULL_DAY, hourLabel, isFullDay, makeRange, timeText, type TimeRange } from "@/lib/time-range";
import { cn } from "@/lib/utils";

const fmt = (d: Date) => formatDate(toIso(d));
function rangeText(r: DateRange) {
  const from = r.from;
  if (!from) return "";
  const to = r.to ?? from;
  return from.getTime() === to.getTime() ? fmt(from) : `${fmt(from)} to ${fmt(to)}`;
}

export type DatePreset = { key: string; label: string; span: DateSpan };
const DOWS: { key: Dow; label: string }[] = [
  { key: "all", label: "All days" },
  { key: "weekday", label: "Weekdays" },
  { key: "weekend", label: "Weekends" },
];

// A date filter for a table toolbar: a button with the label and the chosen dates, and a popover to pick one day or a
// range on the calendar, a quick preset, and (optionally) only weekdays or only weekends. "Clear" removes the filter.
// `dow`/`onDowChange` and `presets` are optional, so a page can keep just the calendar if it wants.
export function DateRangeFilter({
  label,
  value,
  onChange,
  min,
  max,
  className,
  dow = "all",
  onDowChange,
  presets,
  hourly = false,
  marked,
  markedLabel,
  hideTime = false,
  hours: ownHours,
  onHoursChange,
  timeNote,
}: {
  label: string;
  value: DateSpan;
  onChange: (value: DateSpan) => void;
  min: Date;
  max: Date;
  className?: string;
  dow?: Dow;
  onDowChange?: (dow: Dow) => void;
  presets?: DatePreset[];
  /** True on a page that has figures for each hour, so the time of day changes what it shows. Other pages keep daily figures. */
  hourly?: boolean;
  /** Days (YYYY-MM-DD) to shade on the calendar, for example the days an outlet has a GRN. A legend under the calendar says what the shading means. */
  marked?: ReadonlySet<string>;
  /** What a shaded day stands for, written in the legend ("Date with GRN"). Needed with `marked`. */
  markedLabel?: string;
  /** Leaves out the time-of-day box, for a table that has no hourly figures. */
  hideTime?: boolean;
  /** A time of day that belongs to this filter alone, for a table whose rows have a time (when a file was uploaded). Without it the filter uses the page-wide time of day. */
  hours?: TimeRange;
  onHoursChange?: (range: TimeRange) => void;
  /** The sentence under the time boxes, for a filter with its own time of day. */
  timeNote?: string;
}) {
  const shared = useTimeRange();
  const own = ownHours !== undefined && onHoursChange !== undefined;
  const hours = own ? ownHours : shared.range;
  const setHours = own ? onHoursChange : shared.setRange;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>(undefined);
  const [month, setMonth] = useState<Date>(max);
  const timeOn = (hourly || own) && !isFullDay(hours);
  const on = !isOpen(value) || dow !== "all" || timeOn;
  const presetOn = (p: DatePreset) => p.span.from === value.from && p.span.to === value.to;
  const triggerText = [isOpen(value) ? (dow === "all" ? "Any" : "Any date") : spanText(value), dow !== "all" ? dowText(dow) : "", timeOn ? timeText(hours) : ""].filter(Boolean).join(" · ");

  function handleOpenChange(next: boolean) {
    if (next) {
      setDraft(value.from ? { from: fromIso(value.from), to: value.to ? fromIso(value.to) : undefined } : undefined);
      setMonth(value.from ? fromIso(value.from) : max);
    }
    setOpen(next);
  }
  function apply() {
    if (!draft?.from) return;
    onChange({ from: toIso(draft.from), to: toIso(draft.to ?? draft.from) });
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            aria-label={`${label}: ${on ? triggerText : "any date"}. Change`}
            className={cn("h-9 gap-2 rounded-lg border-border bg-card px-2.5 text-sm font-medium shadow-sm hover:bg-muted data-popup-open:bg-muted dark:bg-card dark:hover:bg-muted", className)}
          />
        }
      >
        <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
        <span className="font-normal text-muted-foreground">{label}</span>
        <span className="tabular-nums">{on ? triggerText : "Any"}</span>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
        className="max-h-(--available-height) w-[20rem] max-w-[calc(100vw-2rem)] gap-4 overflow-y-auto p-4"
      >
        {presets?.length ? (
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <Button
                key={p.key}
                variant={presetOn(p) ? "default" : "outline"}
                size="sm"
                className="h-7 rounded-full px-3 text-xs"
                onClick={() => {
                  onChange(p.span);
                  setDraft(p.span.from ? { from: fromIso(p.span.from), to: p.span.to ? fromIso(p.span.to) : undefined } : undefined);
                  if (p.span.from) setMonth(fromIso(p.span.from));
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
        ) : null}
        {onDowChange ? (
          <div className="flex items-center gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Which days of the week">
            {DOWS.map((d) => (
              <Button
                key={d.key}
                variant="ghost"
                size="sm"
                aria-pressed={dow === d.key}
                className={cn("h-7 flex-1 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-background/60", dow === d.key && "bg-background text-foreground shadow-sm hover:bg-background")}
                onClick={() => onDowChange(d.key)}
              >
                {d.label}
              </Button>
            ))}
          </div>
        ) : null}
        {hideTime ? null : (
        <fieldset className="flex flex-col gap-2 rounded-lg border p-3">
          <legend className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground">
            <Clock className="size-3.5" aria-hidden /> Time of day, 24-hour
          </legend>
          <div className="flex items-center gap-2 text-sm">
            <label className="flex flex-1 flex-col gap-1 text-xs text-muted-foreground">
              From
              <select
                value={hours.from}
                onChange={(e) => setHours(makeRange(+e.target.value, hours.to))}
                className="h-8 rounded-md border bg-card px-2 text-sm text-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-1 flex-col gap-1 text-xs text-muted-foreground">
              To
              <select
                value={hours.to}
                onChange={(e) => setHours(makeRange(hours.from, +e.target.value))}
                className="h-8 rounded-md border bg-card px-2 text-sm text-foreground tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => (
                  <option key={h} value={h} disabled={h <= hours.from}>
                    {hourLabel(h)}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="ghost" size="sm" className="mt-4 text-muted-foreground" disabled={isFullDay(hours)} onClick={() => setHours(FULL_DAY)}>
              All day
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {timeNote ?? (hourly ? "Applies to the figures for each hour on this page." : "The figures on this page are daily, so the time of day does not change them here. Pages with hourly figures use it.")}
          </p>
        </fieldset>
        )}
        {marked ? (
          <p className="-mb-2 flex items-center gap-2 text-xs text-muted-foreground">
            <i aria-hidden className="inline-block size-4 shrink-0 rounded-[5px] bg-foreground/15" />
            <span>{markedLabel ?? "Marked date"}</span>
          </p>
        ) : null}
        <Calendar
          mode="range"
          selected={draft}
          onSelect={setDraft}
          month={month}
          onMonthChange={setMonth}
          captionLayout="dropdown"
          startMonth={min}
          endMonth={max}
          disabled={{ before: min, after: max }}
          modifiers={marked ? { marked: (d) => marked.has(toIso(d)) } : undefined}
          modifiersClassNames={marked ? { marked: "rounded-(--cell-radius) bg-foreground/15 font-semibold" } : undefined}
          weekStartsOn={1}
          showOutsideDays={false}
          className="w-full p-0 [--cell-size:--spacing(9)] pointer-coarse:[--cell-size:--spacing(10)]"
          classNames={{ root: "w-full" }}
        />
        <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 flex flex-col gap-3 border-t border-border bg-popover px-4 py-3">
          <p className={cn("text-sm tabular-nums", !draft?.from && "text-muted-foreground")} aria-live="polite">
            {draft?.from ? rangeText(draft) : "No dates selected"}
          </p>
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 text-muted-foreground"
              disabled={!on}
              onClick={() => {
                onChange(NO_SPAN);
                onDowChange?.("all");
                setHours(FULL_DAY);
                setDraft(undefined);
                setOpen(false);
              }}
            >
              Clear
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={apply} disabled={!draft?.from}>
                Apply
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
