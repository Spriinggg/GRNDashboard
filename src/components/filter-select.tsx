"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type SelectOption<T extends string> = { value: T; label: string; icon?: ReactNode; meta?: string };

// The popup list is as wide as its longest option, never narrower than the button.
const listClass = "w-auto min-w-(--anchor-width) max-w-[min(92vw,28rem)]";

// A dropdown for filters: the label in grey and the choice beside it. By default it has no border at rest
// (used in the dashboard header). With `boxed` it is drawn as a small card so it is easy to spot.
// Built on the shadcn Select, so it works with the keyboard and reads well to screen readers.
export function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  boxed = false,
  disabled = false,
  className,
}: {
  label: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  boxed?: boolean;
  // Locks the choice, for example when a person may only see one outlet.
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        if (v) onChange(v as T);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={cn(
          "gap-2 rounded-lg px-2.5 text-sm font-medium data-[size=default]:h-9",
          boxed
            ? "border-border bg-card shadow-sm hover:bg-muted data-popup-open:bg-muted dark:bg-card dark:hover:bg-muted"
            : "border-transparent bg-transparent shadow-none hover:bg-muted data-popup-open:bg-muted dark:bg-transparent dark:hover:bg-muted",
          className,
        )}
      >
        <span className="font-normal text-muted-foreground">{label}</span>
        <SelectValue />
        {options.find((o) => o.value === value)?.icon}
        {options.find((o) => o.value === value)?.meta ? <span className="tabular-nums">{options.find((o) => o.value === value)?.meta}</span> : null}
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false} className={listClass}>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
            {o.icon}
            {o.meta ? <span className="tabular-nums text-muted-foreground">{o.meta}</span> : null}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// The same look as a boxed FilterSelect, but the list has a search box at the top, for a long list such as the outlets.
// Typing narrows the list, Enter picks the first match, and a click on an option picks it.
export function FilterSearchSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  searchPlaceholder = "Search",
  className,
}: {
  label: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  searchPlaceholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options;
  const current = options.find((o) => o.value === value);
  const pick = (v: T) => {
    onChange(v);
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setQ("");
      }}
    >
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`${label}: ${current?.label ?? ""}. Change`}
            className={cn("flex h-9 w-fit items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-sm font-medium whitespace-nowrap shadow-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-muted", className)}
          />
        }
      >
        <span className="font-normal text-muted-foreground">{label}</span>
        <span>{current?.label}</span>
        {current?.meta ? <span className="tabular-nums">{current.meta}</span> : null}
        <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[calc(100vw-2rem)] gap-2 p-2">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && shown[0]) {
                e.preventDefault();
                pick(shown[0].value);
              }
            }}
            className="h-9 pl-8"
          />
        </div>
        <ul role="listbox" aria-label={label} className="max-h-64 overflow-y-auto">
          {shown.map((o) => (
            <li key={o.value} role="option" aria-selected={o.value === value}>
              <button
                type="button"
                onClick={() => pick(o.value)}
                className={cn("flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent", o.value === value && "font-semibold")}
              >
                <span>{o.label}</span>
                <span className="flex items-center gap-2 text-muted-foreground">
                  {o.meta ? <span className="tabular-nums">{o.meta}</span> : null}
                  {o.value === value ? <Check aria-hidden className="size-4 text-foreground" /> : null}
                </span>
              </button>
            </li>
          ))}
          {!shown.length ? <li className="px-2 py-3 text-center text-sm text-muted-foreground">No match</li> : null}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

// A dropdown for forms and table cells. Pair it with a visible label (<Field id=...>) or give it `ariaLabel`.
export function FieldSelect<T extends string>({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  size = "default",
  className,
}: {
  id?: string;
  ariaLabel?: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  size?: "default" | "sm";
  className?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(v) => {
        if (v) onChange(v as T);
      }}
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        size={size}
        className={cn(
          "w-full rounded-lg border-border bg-card px-3 text-sm shadow-none hover:bg-muted data-popup-open:bg-muted data-[size=default]:h-9 dark:bg-card dark:hover:bg-muted",
          className,
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false} className={listClass}>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// Turns a plain list of names into options.
export const toOptions = <T extends string>(list: readonly T[]): SelectOption<T>[] => list.map((v) => ({ value: v, label: v }));
