"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { compact, formatRm as rm } from "@/components/chart-kit";
import { FilterSearch } from "@/components/sales-ui";
import { Tip } from "@/components/tip";
import { Button } from "@/components/ui/button";
import { CAUSE_LABEL } from "@/lib/anomaly-cases";
import type { CaseCause, GridRow } from "@/lib/anomaly-cases";
import { cn } from "@/lib/utils";

const SHOWN = 10; // outlets on a page, so the card keeps its height however many outlets have cases
// One word fits a narrow column. The full name is in the hint, for a screen reader, and in the bar chart beside it.
const SHORT: Record<CaseCause, string> = { unit: "Unit", typing: "Typing", grn: "GRN", wastage: "Wastage", loss: "Loss", other: "Other" };
// One red in four strengths. Only the strongest is dark enough to carry white text.
const STEPS = ["bg-primary/12", "bg-primary/28", "bg-primary/50", "bg-primary text-primary-foreground"];
const stepOf = (v: number, max: number) => Math.min(STEPS.length, Math.max(1, Math.ceil((v / max) * STEPS.length))) - 1;

// Which outlet keeps making which mistake: a row for each outlet, a column for each cause, darker for more. It is a real table, so it reads with a
// screen reader and keyboard. A cell narrows the page to that outlet and cause; choosing it again lets go.
export function CauseHeatmap({ rows, causes, measure, selectedOutlet, selectedCause, onPick }: { rows: GridRow[]; causes: CaseCause[]; measure: "count" | "value"; selectedOutlet: string | null; selectedCause: CaseCause | null; onPick: (ok: string, cause: CaseCause) => void }) {
  const [want, setWant] = useState(0);
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const sorted = [...rows].sort((a, b) => b[measure] - a[measure] || b.value - a.value);
  const found = needle ? sorted.filter((r) => r.outlet.toLowerCase().includes(needle)) : sorted;
  const pages = Math.max(1, Math.ceil(found.length / SHOWN));
  const page = Math.min(want, pages - 1); // fewer outlets after a filter: stay on a page that exists
  const shown = found.slice(page * SHOWN, (page + 1) * SHOWN);
  const blanks = sorted.length > SHOWN ? SHOWN - Math.max(1, shown.length) : 0; // the last page and a search keep the height of a full page
  const cells = sorted.flatMap((r) => causes.flatMap((c) => (r.cells[c] ? [{ r, c, v: r.cells[c]![measure] }] : []))).sort((a, b) => b.v - a.v);
  const max = cells[0]?.v ?? 1;
  const text = (v: number) => (measure === "count" ? String(v) : compact(v));
  // A pair is only worth naming when it repeats and nothing else matches it.
  const lead = cells[0] && cells[0].r.cells[cells[0].c]!.count > 1 && cells[1]?.v !== max ? cells[0] : null;

  return (
    <section aria-label="Causes by outlet" className="flex min-w-0 flex-col gap-4 border-t p-6 xl:col-span-7 xl:border-t-0 xl:border-l">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Which outlet repeats which mistake</h3>
        {sorted.length > SHOWN ? (
          <FilterSearch
            value={q}
            onChange={(v) => {
              setQ(v);
              setWant(0);
            }}
            placeholder="Search outlet"
          />
        ) : null}
      </div>
      {lead ? (
        <p className="text-sm">
          <b className="font-semibold">{lead.r.outlet}</b> stands out: {CAUSE_LABEL[lead.c].toLowerCase()}, {measure === "count" ? `${lead.v} times` : rm(lead.v)}.
        </p>
      ) : null}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[500px] table-fixed border-separate border-spacing-1 text-sm">
          <thead>
            <tr className="align-bottom text-xs text-muted-foreground">
              <th scope="col" className="sticky left-0 z-10 w-36 bg-card pb-1 text-left font-medium">Outlet</th>
              {causes.map((c) => (
                <th key={c} scope="col" className={cn("px-1 pb-1 text-center font-medium", selectedCause === c && "text-foreground")} title={CAUSE_LABEL[c]} aria-label={CAUSE_LABEL[c]}>{SHORT[c]}</th>
              ))}
              <th scope="col" className="w-12 pb-1 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.ok}>
                <th scope="row" className="sticky left-0 z-10 truncate bg-card pr-2 text-left font-medium" title={r.outlet}>{r.outlet}</th>
                {causes.map((c) => {
                  const cell = r.cells[c];
                  if (!cell) return <td key={c} className="h-9 rounded-md bg-muted/50"><span className="sr-only">None</span></td>;
                  const on = selectedOutlet === r.ok && selectedCause === c;
                  const off = !on && ((selectedOutlet !== null && selectedOutlet !== r.ok) || (selectedCause !== null && selectedCause !== c));
                  const say = `${CAUSE_LABEL[c]} at ${r.outlet}: ${cell.count} ${cell.count === 1 ? "count" : "counts"}, ${rm(cell.value)}`;
                  return (
                    <td key={c} className="p-0">
                      <Tip text={say} block>
                        <button
                          type="button"
                          aria-label={say}
                          aria-pressed={on}
                          onClick={() => onPick(r.ok, c)}
                          className={cn("h-9 w-full rounded-md font-semibold tabular-nums outline-none hover:ring-2 hover:ring-foreground/30 focus-visible:ring-2 focus-visible:ring-ring", STEPS[stepOf(cell[measure], max)], on && "ring-2 ring-foreground", off && "opacity-30")}
                        >
                          {text(cell[measure])}
                        </button>
                      </Tip>
                    </td>
                  );
                })}
                <td className="text-right font-semibold tabular-nums">{text(r[measure])}</td>
              </tr>
            ))}
            {!shown.length ? (
              <tr>
                <td colSpan={causes.length + 2} className="h-9 text-center text-muted-foreground">
                  No outlet with a saved cause matches “{q.trim()}”.
                </td>
              </tr>
            ) : null}
            {Array.from({ length: blanks }, (_, i) => (
              <tr key={`blank-${i}`} aria-hidden>
                <td colSpan={causes.length + 2} className="h-9" />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <p className="flex items-center gap-1.5">
          {measure === "count" ? "Counts: fewer" : "RM: less"}
          {STEPS.map((s) => <i key={s} aria-hidden className={cn("inline-block h-3 w-5 rounded-[3px]", s)} />)}
          more
        </p>
        {sorted.length > SHOWN ? (
          <nav aria-label="Outlets, pages" className="flex items-center gap-1">
            <span aria-live="polite" className="mr-1 tabular-nums">
              {shown.length ? `${page * SHOWN + 1} to ${page * SHOWN + shown.length} of ${found.length}` : 0} {found.length === 1 ? "outlet" : "outlets"}
            </span>
            <Button variant="outline" size="icon-sm" aria-label="Previous outlets" disabled={page === 0} onClick={() => setWant(page - 1)}>
              <ChevronLeft aria-hidden />
            </Button>
            <Button variant="outline" size="icon-sm" aria-label="Next outlets" disabled={page >= pages - 1} onClick={() => setWant(page + 1)}>
              <ChevronRight aria-hidden />
            </Button>
          </nav>
        ) : (
          <p>Outlets with no cause saved are not listed.</p>
        )}
      </div>
    </section>
  );
}
