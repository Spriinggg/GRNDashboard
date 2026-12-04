"use client";

import { CalendarDays } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDate, fromIso, toIso } from "@/lib/date-span";
import { todayIso } from "@/lib/today";
import { cn } from "@/lib/utils";

// A calendar to pick one day, for a page that is about a single day. Any day up to today can be picked, the days in `available`
// (YYYY-MM-DD) are the ones that have data and are shown in bold, so a day without a count says so on the page instead of being locked. The look is the same as the date filter of the other pages.
export function DayPicker({ label, value, available, onChange, className }: { label: string; value: string; available: string[]; onChange: (iso: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date | undefined>(undefined);
  const have = useMemo(() => new Set(available), [available]);
  const sorted = useMemo(() => [...available].sort(), [available]);
  const min = sorted.length ? fromIso(sorted[0]) : new Date();
  const today = todayIso();
  const lastIso = sorted.length ? sorted[sorted.length - 1] : today;
  const max = fromIso(lastIso > today ? lastIso : today);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setMonth(value ? fromIso(value) : max);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            aria-label={`${label}: ${value ? formatDate(value) : "none"}. Change`}
            disabled={!sorted.length}
            className={cn("h-9 gap-2 rounded-lg border-border bg-card px-2.5 text-sm font-medium shadow-sm hover:bg-muted data-popup-open:bg-muted dark:bg-card dark:hover:bg-muted", className)}
          />
        }
      >
        <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
        <span className="font-normal text-muted-foreground">{label}</span>
        <span className="tabular-nums">{value ? formatDate(value) : "No days"}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[20rem] max-w-[calc(100vw-2rem)] gap-3 p-4">
        <Calendar
          mode="single"
          selected={value ? fromIso(value) : undefined}
          onSelect={(d) => {
            if (!d) return;
            onChange(toIso(d));
            setOpen(false);
          }}
          month={month}
          onMonthChange={setMonth}
          captionLayout="dropdown"
          startMonth={min}
          endMonth={max}
          disabled={(d) => toIso(d) > today}
          modifiers={{ hasData: (d) => have.has(toIso(d)) }}
          modifiersClassNames={{ hasData: "font-bold" }}
          weekStartsOn={1}
          showOutsideDays={false}
          className="w-full p-0 [--cell-size:--spacing(9)] pointer-coarse:[--cell-size:--spacing(10)]"
          classNames={{ root: "w-full" }}
        />
        <p className="text-xs text-muted-foreground">Bold days have a stock count. {sorted.length} {sorted.length === 1 ? "day" : "days"} for this outlet.</p>
      </PopoverContent>
    </Popover>
  );
}
