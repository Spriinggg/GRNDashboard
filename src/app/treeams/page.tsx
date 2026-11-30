"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useData } from "@/components/data-provider";
import { PageHeader } from "@/components/page-header";
import { EmptyNote, Stat } from "@/components/stat-card";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TARGET } from "@/lib/treeams-mock";
import { cn } from "@/lib/utils";

// The checklist sections the Treeams report gives, in the order they are run.
const PREF = ["Opening", "Closing", "Manager", "Cash"];
const orderOf = (t: string) => (PREF.indexOf(t) < 0 ? 99 : PREF.indexOf(t));
const pct = (v: number | null) => (v == null ? "—" : Math.round(v) + "%");
// Green at or above the target, amber within twenty points of it, red below that.
const tone = (v: number | null) => (v == null ? "text-muted-foreground" : v >= TARGET ? "text-success" : v >= TARGET - 20 ? "text-foreground" : "text-danger");

export default function Treeams() {
  const { checklist } = useData();
  const [q, setQ] = useState("");

  const m = useMemo(() => {
    const outs = Object.keys(checklist);
    const types: string[] = [];
    outs.forEach((o) => Object.keys(checklist[o]).forEach((t) => !types.includes(t) && types.push(t)));
    types.sort((a, b) => orderOf(a) - orderOf(b));
    let gd = 0;
    let ge = 0;
    const rows = outs.map((o) => {
      let d = 0;
      let e = 0;
      const per: Record<string, number | null> = {};
      types.forEach((t) => {
        const x = checklist[o][t];
        per[t] = x ? (x.exp ? (x.done / x.exp) * 100 : 0) : null;
        if (x) {
          d += x.done;
          e += x.exp;
        }
      });
      gd += d;
      ge += e;
      return { o, per, overall: e ? (d / e) * 100 : 0 };
    });
    rows.sort((a, b) => a.overall - b.overall);
    return { types, rows, gd, ge, overall: ge ? (gd / ge) * 100 : 0 };
  }, [checklist]);

  const needle = q.trim().toLowerCase();
  const shown = needle ? m.rows.filter((r) => r.o.toLowerCase().includes(needle)) : m.rows;
  const best = m.rows[m.rows.length - 1];
  const worst = m.rows[0];
  const under = m.rows.filter((r) => r.overall < TARGET).length;

  return (
    <>
      <PageHeader title="Treeams checklists" subtitle="Did each outlet finish its daily operational checklists? Tasks ticked out of tasks expected, from the uploaded Treeams report." />

      {!m.rows.length ? (
        <EmptyNote>No checklist data yet. Upload the Treeams checklist report (.xlsx) on the Upload page, then it shows here.</EmptyNote>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Overall tasks done" value={Math.round(m.overall) + "%"} sub={`${m.gd.toLocaleString("en")} of ${m.ge.toLocaleString("en")} · target ${TARGET}%`} />
            <Stat label="Outlets under target" value={`${under} of ${m.rows.length}`} sub={`below ${TARGET}%`} />
            <Stat label="Best" value={best.o} sub={Math.round(best.overall) + "%"} />
            <Stat label="Needs attention" value={worst.o} sub={Math.round(worst.overall) + "%"} />
          </div>

          <Card className="gap-0 overflow-hidden py-0 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
              <span className="text-sm font-semibold">By outlet, lowest first</span>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search outlet" className="h-9 w-48 pl-8" />
              </div>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Outlet</TableHead>
                    {m.types.map((t) => (
                      <TableHead key={t} className="text-right">{t}</TableHead>
                    ))}
                    <TableHead className="text-right">Overall</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((r) => (
                    <TableRow key={r.o}>
                      <TableCell className="font-medium">{r.o}</TableCell>
                      {m.types.map((t) => (
                        <TableCell key={t} className={cn("text-right font-semibold tabular-nums", tone(r.per[t]))}>{pct(r.per[t])}</TableCell>
                      ))}
                      <TableCell className={cn("text-right font-bold tabular-nums", tone(r.overall))}>{pct(r.overall)}</TableCell>
                    </TableRow>
                  ))}
                  {!shown.length ? (
                    <TableRow>
                      <TableCell colSpan={m.types.length + 2} className="py-6 text-center text-sm text-muted-foreground">No outlet matches “{q.trim()}”.</TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
            <p className="border-t px-4 py-3 text-xs text-muted-foreground">
              The Treeams report gives tasks done out of tasks expected for each outlet and checklist. Day-by-day, on-time vs late, and who completed each one need a richer export.
            </p>
          </Card>
        </div>
      )}
    </>
  );
}
