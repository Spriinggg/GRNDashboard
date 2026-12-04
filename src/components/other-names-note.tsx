"use client";

import { ChevronDown, Info } from "lucide-react";
import { useId, useState } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// A short line for the saved days whose names are not one of the 46 HQ outlets (closed outlets, test storages, other brands). They stay in
// Supabase but no page uses them. The line says only how many; the names are one click away, in a list that can be scanned.
export function OtherNamesNote({ names }: { names: { key: string; days: number }[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (!names.length) return null;
  const days = names.reduce((n, h) => n + h.days, 0);
  const many = names.length === 1 ? "1 other name" : `${names.length} other names`;
  return (
    <Card role="note" className="gap-0 p-0 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
        <Info aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <p className="min-w-0 flex-1 text-sm">
          <b className="font-semibold tabular-nums">{days.toLocaleString("en")} saved outlet days</b> from {many} are kept but not used. Only the 46 HQ outlets appear on the pages.
        </p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-primary outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? "Hide names" : "See names"}
          <ChevronDown aria-hidden className={cn("size-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
        </button>
      </div>
      {open ? (
        <ul id={id} className="grid max-h-56 grid-cols-1 gap-x-6 overflow-auto border-t px-4 py-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {names.map((h) => (
            <li key={h.key} className="flex items-baseline justify-between gap-3 border-b border-dashed py-1.5 last:border-b-0">
              <span className="min-w-0 truncate" title={h.key}>
                {h.key}
              </span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{h.days.toLocaleString("en")} days</span>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
