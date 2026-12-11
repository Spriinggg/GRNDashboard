"use client";

import { Legend } from "@/components/chart-kit";
import { SHOW_SAMPLE } from "@/lib/flags";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { todayIso } from "@/lib/today";
import { formatDate } from "@/lib/date-span";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FoodCostBars, VarianceBars } from "@/components/charts";
import { useData } from "@/components/data-provider";
import { DayPicker } from "@/components/day-picker";
import { FilterSearchSelect, FilterSelect } from "@/components/filter-select";
import { ItemStatus } from "@/components/item-status";
import { Kpis } from "@/components/kpi-strip";
import { LoadingDays } from "@/components/loading-days";
import { PageHeader } from "@/components/page-header";
import { Chip, FilterBar, FilterSearch } from "@/components/sales-ui";
import { SortHead, TablePagination } from "@/components/table-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { useTableView } from "@/hooks/use-table-view";
import { RANK, RM, RM2, cap, datesFor, fmtD, money, outletsOf, signTone, statusOf, toIsoDate, totVar, weekToDate } from "@/lib/calc";
import { cn } from "@/lib/utils";

// The original view of this app, kept as it was: one outlet and one day, from the real files. Every counted item against what the
// system expects, the day's food cost against the ideal, and a click on an item opens its movement timeline. The outlet and day are
// chosen in the top bar. The filters live in the address (?st= and ?cat=), so a filtered view can be shared as a link.
const ST_LABEL: Record<string, string> = { all: "All", flagged: "Needs checking", crit: "Critical", warn: "Short", good: "On target", info: "Surplus or over" };

function DayVariance() {
  const { store, curO, curD, setOutlet, setDate, loadSample, setOpenCode } = useData();
  // The day this page opens on is today, as on every other page. The data's own last day is one click away when today has no count.
  const [wantIso, setWantIso] = useState(todayIso());
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const st = sp.get("st") || "all";
  const cat = sp.get("cat") || "all";
  const [query, setQuery] = useState("");
  // The filters of the item table itself, apart from the ones at the head of the page.
  const [tq, setTq] = useState("");
  const [tst, setTst] = useState("all");
  const [tcat, setTcat] = useState("all");

  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(sp.toString());
    if (v === "all") p.delete(k);
    else p.set(k, v);
    router.replace(p.toString() ? `${path}?${p}` : path);
  };
  const clearAll = () => {
    setQuery("");
    router.replace(path);
  };

  // The outlet and the day this page is about, chosen here with the other filters.
  const outletOptions = useMemo(() => {
    const os = outletsOf(store);
    return Object.keys(os).map((ok) => ({ value: ok, label: os[ok].name, meta: `${os[ok].dates.length}d` }));
  }, [store]);
  // The days this outlet has, as dates for the calendar, and back to the store's own text for a day picked on it.
  const dateOfIso = useMemo(() => new Map((curO ? datesFor(store, curO) : []).map((x) => [toIsoDate(x), x])), [store, curO]);
  const dayIsos = useMemo(() => [...dateOfIso.keys()], [dateOfIso]);
  const dayKey = dateOfIso.get(wantIso);
  const d = curO && dayKey ? (store[curO + "|" + dayKey] ?? null) : null;
  const latestIso = [...dayIsos].sort().slice(-1)[0] ?? "";
  // The data provider follows the day shown, so the item timeline opens on the same day.
  useEffect(() => {
    if (dayKey && dayKey !== curD) setDate(dayKey);
  }, [dayKey, curD, setDate]);

  const items = useMemo(() => d?.items ?? [], [d]);
  // The original order is the largest shortfall first.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((it) => {
        const s = statusOf(it)[0];
        if (st === "flagged" && s === "good") return false;
        if (st !== "all" && st !== "flagged" && s !== st) return false;
        if (cat !== "all" && it.cat !== cat) return false;
        if (q && !(it.name + " " + it.code + " " + it.cat).toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => a.varrm - b.varrm);
  }, [items, query, st, cat]);

  // The table narrows its own rows on top of the filters at the head of the page.
  const shown = useMemo(() => {
    const t = tq.trim().toLowerCase();
    return filtered.filter((it) => {
      const s = statusOf(it)[0];
      if (tst === "flagged" ? s === "good" : tst !== "all" && s !== tst) return false;
      if (tcat !== "all" && it.cat !== tcat) return false;
      return !t || (it.name + " " + it.code + " " + it.cat).toLowerCase().includes(t);
    });
  }, [filtered, tq, tst, tcat]);
  const tNarrowed = tq.trim() !== "" || tst !== "all" || tcat !== "all";
  const clearTable = () => {
    setTq("");
    setTst("all");
    setTcat("all");
  };
  const clearEverything = () => {
    clearAll();
    clearTable();
  };

  const view = useTableView(shown, {
    resetKey: `${st}|${cat}|${query.trim().toLowerCase()}|${tq.trim().toLowerCase()}|${tst}|${tcat}`,
    sorts: { name: (r) => r.name, sys: (r) => r.sys, phys: (r) => r.phys, varq: (r) => r.varq, value: (r) => r.varrm, status: (r) => RANK[statusOf(r)[0]] },
  });

  if (curO && !d?.items && dayIsos.length) {
    const outletName = outletOptions.find((o) => o.value === curO)?.label ?? curO;
    return (
      <>
        <PageHeader title="Food variance, one day" subtitle="Every counted item against what the system expects, for one outlet and day." />
        <LoadingDays />
        <FilterBar active={[]} onClearAll={() => {}} summary={`${outletName} · ${formatDate(wantIso)}`}>
          <FilterSearchSelect label="Outlet" value={curO} onChange={setOutlet} options={outletOptions} searchPlaceholder="Search outlets" />
          <DayPicker label="Day" value={wantIso} available={dayIsos} onChange={setWantIso} />
        </FilterBar>
        <Card className="gap-0 p-0 shadow-sm">
          <div className="px-4 py-12 text-center">
            <p className="font-semibold">No stock count for {outletName} on {formatDate(wantIso)}</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">This page opens on today. Pick another day above, or open the latest day this outlet has.</p>
            {latestIso ? (
              <Button className="mt-4" onClick={() => setWantIso(latestIso)}>
                Go to {formatDate(latestIso)}
              </Button>
            ) : null}
          </div>
        </Card>
      </>
    );
  }

  if (!d || !d.items) {
    return (
      <>
        <PageHeader title="Food variance, one day" subtitle="Every counted item against what the system expects, for one outlet and day." />
        <LoadingDays />
        <Card className="gap-0 p-0 shadow-sm">
          <div className="px-4 py-12 text-center">
            <p className="font-semibold">No day loaded</p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Upload the Stock Count file for an outlet and day to see the item by item variance.</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button nativeButton={false} render={<Link href="/upload" />}>Go to Upload</Button>
              {SHOW_SAMPLE ? (
                <Button variant="outline" onClick={loadSample}>
                  Load sample day
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      </>
    );
  }

  const c = { crit: 0, warn: 0, good: 0, info: 0 };
  items.forEach((i) => c[statusOf(i)[0]]++);
  const flagged = items.length - c.good;
  const cats = [...new Set(items.map((i) => i.cat))].sort();
  const narrowed = st !== "all" || cat !== "all" || query.trim() !== "" || tNarrowed;
  const sum = shown.reduce((s, x) => s + x.varrm, 0);
  const pick = (v: string) => setParam("st", st === v ? "all" : v);

  const tot = totVar(d);
  const food = items.filter((x) => x.cat === "FOOD").reduce((s, x) => s + x.varrm, 0);
  const shortfall = items.filter((x) => x.varrm < 0).reduce((s, x) => s + x.varrm, 0);
  const m = money(d);
  const wtd = m.ok ? weekToDate(store, d.ok) : null;
  // The largest items either way, shortest first, so the worst shortfall is at the top. A click opens the item.
  const top = items
    .filter((x) => Math.abs(x.varrm) >= 10)
    .sort((a, b) => Math.abs(b.varrm) - Math.abs(a.varrm))
    .slice(0, 7)
    .sort((a, b) => a.varrm - b.varrm)
    .map((x) => ({ label: x.name, value: x.varrm, key: x.code }));

  return (
    <>
      <PageHeader title="Food variance, one day" subtitle={`${d.outlet} · ${fmtD(d.date)} · expected close is what Codemax holds, counted is the physical stock take`} />
      <LoadingDays />

      <FilterBar
        active={[
          ...(st !== "all" ? [{ key: "st", label: `Status: ${ST_LABEL[st]}`, onClear: () => setParam("st", "all") }] : []),
          ...(cat !== "all" ? [{ key: "cat", label: `Category: ${cap(cat.toLowerCase())}`, onClear: () => setParam("cat", "all") }] : []),
          ...(query.trim() ? [{ key: "q", label: `Search: “${query.trim()}”`, onClear: () => setQuery("") }] : []),
        ]}
        onClearAll={clearAll}
        summary={`${d.outlet} · ${fmtD(d.date)} · ${filtered.length} of ${items.length} items`}
      >
        <FilterSearch value={query} onChange={setQuery} placeholder="Search items" />
        <FilterSearchSelect label="Outlet" value={curO ?? ""} onChange={setOutlet} options={outletOptions} searchPlaceholder="Search outlets" />
        <DayPicker label="Day" value={wantIso} available={dayIsos} onChange={setWantIso} />
        <FilterSelect
          boxed
          label="Status"
          value={st}
          onChange={(v) => setParam("st", v)}
          options={[
            { value: "all", label: "All", meta: String(items.length) },
            { value: "flagged", label: "Needs checking", meta: String(flagged) },
            { value: "crit", label: "Critical", meta: String(c.crit) },
            { value: "warn", label: "Short", meta: String(c.warn) },
            { value: "good", label: "On target", meta: String(c.good) },
            { value: "info", label: "Surplus or over", meta: String(c.info) },
          ]}
        />
        <FilterSelect boxed label="Category" value={cat} onChange={(v) => setParam("cat", v)} options={[{ value: "all", label: "All categories" }, ...cats.map((x) => ({ value: x, label: cap(x.toLowerCase()) }))]} />
      </FilterBar>

      <section aria-label="Summary" className="flex flex-col gap-2">
        <Kpis
          label="Items that need attention"
          kpis={[
            { key: "flagged", label: "items need checking", count: flagged, note: `${items.length} counted, ${flagged} outside RM 10 of the system. Total ${RM(tot)}.`, tone: c.crit ? "danger" : c.warn ? "warning" : undefined, on: st === "flagged", onPick: () => pick("flagged") },
            { key: "crit", label: "critical, short by RM 50 or more", count: c.crit, note: "Items counted far below what the system expects.", tone: "danger", on: st === "crit", onPick: () => pick("crit") },
            { key: "good", label: "on target, within RM 10", count: c.good, note: "Items where the count matches the system.", on: st === "good", onPick: () => pick("good") },
          ]}
        />
        <p className="text-xs text-muted-foreground">Click a figure to filter the items. Figures are for {d.outlet} on {fmtD(d.date)}. Change the outlet or the day in the filters above.</p>
      </section>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="The day" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-4 border-b p-6 lg:col-span-6 lg:border-r lg:border-b-0">
            <div>
              <h2 className="text-base font-semibold">Food variance for the day</h2>
              <p className="text-xs text-muted-foreground">Counted stock against what the system expects. Short is negative.</p>
            </div>
            <p className={cn("font-display text-[40px] leading-none font-bold tracking-tight tabular-nums", signTone(tot))}>{RM(tot)}</p>
            <dl className="grid grid-cols-3 gap-3 text-sm">
              {(
                [
                  ["Food only", RM(food), signTone(food)],
                  ["Total shortfall", RM(shortfall), signTone(shortfall)],
                  ["Sales", m.ok ? RM(m.sales) : "n/a", ""],
                ] as const
              ).map(([k, v, tone]) => (
                <div key={k} className="border-l pl-3">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className={cn("text-base font-bold tabular-nums", tone)}>{v}</dd>
                </div>
              ))}
            </dl>
            {top.length ? (
              <div>
                <h3 className="mb-1 text-sm font-semibold">Biggest variances</h3>
                <VarianceBars rows={top} onPick={(code) => setOpenCode(code)} />
                <Legend items={[{ color: "var(--danger)", label: "Short (RM)" }, { color: "var(--muted-foreground)", label: "Over (RM)" }]} />
              </div>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-6">
            <div>
              <h2 className="text-base font-semibold">Food cost against ideal</h2>
              <p className="text-xs text-muted-foreground">Share of sales spent on food: what was used against what the recipe says it should be.</p>
            </div>
            {m.ok ? (
              <FoodCostBars today={m} wtd={wtd && wtd.days > 1 ? wtd : null} />
            ) : (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">Food cost needs the sales file and the stock movement file for this day. Upload them on the Upload page to see it.</p>
            )}
          </div>
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4 pb-3">
          <FilterSearch value={tq} onChange={setTq} placeholder="Search items in this table" />
          <FilterSelect
            boxed
            label="Status"
            value={tst}
            onChange={setTst}
            options={[
              { value: "all", label: "Any" },
              { value: "flagged", label: "Needs checking" },
              { value: "crit", label: "Critical" },
              { value: "warn", label: "Short" },
              { value: "good", label: "On target" },
              { value: "info", label: "Surplus or over" },
            ]}
          />
          <FilterSelect boxed label="Category" value={tcat} onChange={setTcat} options={[{ value: "all", label: "Any" }, ...cats.map((x) => ({ value: x, label: cap(x.toLowerCase()) }))]} />
        </div>
        {tNarrowed ? (
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
            {tq.trim() ? <Chip label={`Search: “${tq.trim()}”`} onClear={() => setTq("")} /> : null}
            {tst !== "all" ? <Chip label={`Status: ${ST_LABEL[tst]}`} onClear={() => setTst("all")} /> : null}
            {tcat !== "all" ? <Chip label={`Category: ${cap(tcat.toLowerCase())}`} onClear={() => setTcat("all")} /> : null}
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearTable}>
              Clear all
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-4 py-3">
          <p aria-live="polite" className="text-sm">
            <span key={`${shown.length}-${Math.round(sum)}`} className="animate-in fade-in duration-300">
              <b className="text-base font-semibold tabular-nums">
                {shown.length} {shown.length === 1 ? "item" : "items"}
              </b>
              <span className={cn("tabular-nums", signTone(sum) || "text-muted-foreground")}> · {RM(sum)}</span>
            </span>
            {st !== "all" ? <span className="text-muted-foreground"> · {ST_LABEL[st]}</span> : null}
            {query.trim() ? <span className="text-muted-foreground"> · matching “{query.trim()}”</span> : null}
          </p>
          {narrowed ? (
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearEverything}>
              Clear filters
            </Button>
          ) : null}
        </div>
        <div className="overflow-x-auto px-2 pb-2">
          <Table className="min-w-[860px]">
            <TableHeader>
              <TableRow>
                <SortHead label="Item" sortKey="name" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                <SortHead label="Expected" sortKey="sys" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Counted" sortKey="phys" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Variance qty" sortKey="varq" sort={view.sort} onSort={view.toggleSort} className="text-center" />
                <SortHead label="Value" sortKey="value" sort={view.sort} onSort={view.toggleSort} className="text-right" />
                <SortHead label="Status" sortKey="status" sort={view.sort} onSort={view.toggleSort} className="text-center" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.rows.map((it) => (
                <TableRow key={it.code} className="cursor-pointer" onClick={() => setOpenCode(it.code)}>
                  <TableCell className="pl-3">
                    <button
                      type="button"
                      aria-label={`Open ${it.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenCode(it.code);
                      }}
                      className="rounded text-left font-bold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {it.name}
                    </button>
                    <span className="block text-xs text-muted-foreground">
                      {it.code} · {cap(it.cat.toLowerCase())}
                    </span>
                  </TableCell>
                  <TableCell className="text-center tabular-nums">
                    {it.sys} {it.uom}
                  </TableCell>
                  <TableCell className="text-center tabular-nums">
                    {it.phys} {it.uom}
                  </TableCell>
                  <TableCell className="text-center tabular-nums">{it.varq}</TableCell>
                  <TableCell className={cn("text-right font-bold tabular-nums", signTone(it.varrm))}>{RM2(it.varrm)}</TableCell>
                  <TableCell className="text-center">
                    <ItemStatus item={it} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {shown.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="font-semibold">No items match these filters</p>
              <Button variant="outline" className="mt-4" onClick={clearEverything}>
                Clear filters
              </Button>
            </div>
          ) : null}
        </div>
        <TablePagination view={view} noun="items" note="Status: critical is RM 50 or more short, short is RM 10 to RM 50, on target is within RM 10. Click an item to see its movement." />
      </Card>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <DayVariance />
    </Suspense>
  );
}
