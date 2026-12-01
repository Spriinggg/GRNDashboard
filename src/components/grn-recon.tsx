"use client";

import { useMemo, useState } from "react";
import { useData } from "@/components/data-provider";
import { FilterSearchSelect, FilterSelect } from "@/components/filter-select";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dKey, fmtD, grnCheck } from "@/lib/calc";
import { cn } from "@/lib/utils";

// Each delivered item on a GRN, matched to the receiving the system recorded under the same GRN number.
// The outlet and the day are chosen here. It opens on the latest day that has a GRN, or on the day open elsewhere when none has one.
export function GrnCrossCheck() {
  const { store, cur } = useData();
  const [pickO, setPickO] = useState<string | null>(null);
  const [pickD, setPickD] = useState<string | null>(null);

  const days = useMemo(() => Object.values(store).sort((a, b) => dKey(b.date) - dKey(a.date)), [store]);
  const start = useMemo(() => days.find((x) => x.grns?.length) ?? cur ?? days[0] ?? null, [days, cur]);
  const ok = pickO ?? start?.ok ?? null;
  const ofOutlet = useMemo(() => days.filter((x) => x.ok === ok), [days, ok]);
  // A day chosen before the outlet changed no longer applies. Without a choice, the latest day with a GRN opens, else the latest day.
  const date = (pickD && ofOutlet.some((x) => x.date === pickD) ? pickD : null) ?? (pickO === null ? start?.date : (ofOutlet.find((x) => x.grns?.length) ?? ofOutlet[0])?.date) ?? null;
  const d = ok && date ? (store[`${ok}|${date}`] ?? null) : null;

  const outletOptions = useMemo(() => {
    const m = new Map<string, { name: string; grn: number }>();
    for (const x of days) {
      const e = m.get(x.ok) ?? { name: x.outlet, grn: 0 };
      if (x.grns?.length) e.grn++;
      m.set(x.ok, e);
    }
    return [...m.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([value, e]) => ({ value, label: e.name, meta: e.grn ? `${e.grn} with GRN` : undefined }));
  }, [days]);
  const dayOptions = useMemo(() => ofOutlet.map((x) => ({ value: x.date, label: fmtD(x.date), meta: x.grns?.length ? `${x.grns.length} GRN` : undefined })), [ofOutlet]);

  const checks = grnCheck(d);
  const note = (t: string) => <Card className="p-5 text-sm text-muted-foreground">{t}</Card>;
  return (
    <section aria-labelledby="grn-check" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h2 id="grn-check" className="font-display text-xl font-bold">
            GRN cross-check{d ? `, ${d.outlet} ${d.date}` : ""}
          </h2>
          <p className="text-sm text-muted-foreground">Each delivered item on the GRN, matched to the system’s recorded receiving by GRN number.</p>
        </div>
        {outletOptions.length ? (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Outlet and day for the GRN cross-check">
            <FilterSearchSelect
              label="Outlet"
              value={ok ?? ""}
              onChange={(v) => {
                setPickO(v);
                setPickD(null);
              }}
              options={outletOptions}
              searchPlaceholder="Search outlets"
            />
            <FilterSelect boxed label="Day" value={date ?? ""} onChange={setPickD} options={dayOptions} />
          </div>
        ) : null}
      </div>
      {!d || !checks
        ? note("No GRN uploaded for this day. Upload the GRN PDF(s) on the Upload page to cross-check what was delivered against what the system recorded.")
        : !d.mv
          ? note("GRN loaded. Upload this day’s Stock Movement to run the cross-check.")
          : checks.map((g) => (
              <Card key={g.no} className="gap-0 overflow-hidden py-0 shadow-sm">
                <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
                  <h3 className="font-semibold">GRN {g.no}</h3>
                  <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", g.miss ? "bg-danger-soft text-danger" : "bg-success-soft text-success")}>
                    {g.rec}/{g.total} recorded{g.miss ? ` · ${g.miss} missing` : ""}
                  </span>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">GRN qty</TableHead>
                      <TableHead className="text-right">System IN</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {g.items.map((it) => (
                      <TableRow key={it.code}>
                        <TableCell>
                          <div className="font-medium">{it.code}</div>
                          <div className="text-xs text-muted-foreground">{(it.desc || "").slice(0, 36)}</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {it.qty} {it.uom}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{it.status === "miss" ? "—" : `${it.inq} ${it.inuom}`}</TableCell>
                        <TableCell>
                          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", it.status === "miss" ? "bg-danger-soft text-danger" : "bg-success-soft text-success")}>
                            {it.status === "miss" ? "NOT recorded" : it.status === "exact" ? "recorded" : "recorded (converted)"}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            ))}
    </section>
  );
}
