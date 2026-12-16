"use client";

import { SHOW_SAMPLE } from "@/lib/flags";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChannelLogo } from "@/components/channel-parts";
import { OverviewCard } from "@/components/dashboard-parts";
import type { Change, Preset } from "@/components/dashboard-parts";
import { HBars, Ring, SalesArea, TargetLine, Waterfall, compact } from "@/components/dashboard-charts";
import { DateRangeFilter } from "@/components/date-range-filter";
import { useData } from "@/components/data-provider";
import { fmtDelta } from "@/components/drill-chart";
import { FilterSelect } from "@/components/filter-select";
import { OutletMap } from "@/components/outlet-map";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSearch } from "@/components/sales-ui";
import { RM, signTone } from "@/lib/calc";
import { dayRows } from "@/lib/checks";
import { units as itemUnits, useItemSalesSpan } from "@/lib/item-sales";
import { useLastUpload } from "@/lib/last-upload";
import { periodOfDay } from "@/lib/shopee-fees";
import { LoadRing } from "@/components/load-ring";
import { PageSkeleton } from "@/components/page-skeleton";
import { CHANNELS } from "@/lib/channel-mock";
import { MTD_SPAN, SAMPLE_MAX, SAMPLE_MIN, buildOverview, outletMetrics, previousSpan, spanDays } from "@/lib/dashboard-data";
import { dowText, isOpen, spanText, toIso } from "@/lib/date-span";
import type { DateSpan, Dow } from "@/lib/date-span";
import { TARGET as LABOUR_TARGET } from "@/lib/labour-mock";
import { LATEST_ISO, MONTHS, OUTLETS, REGION_LABEL, TODAY_SPAN } from "@/lib/overview-mock";
import { previousMonthIso } from "@/lib/today";
import { outletLocations } from "@/lib/outlet-locations";
import type { Region } from "@/lib/outlet-locations";
import type { MapPin } from "@/lib/outlet-pins";
import { outletRows } from "@/lib/outlets";
import { TARGET as TREAMS_TARGET } from "@/lib/treeams-mock";

// The dashboard opens on today. "Clear" and the reset go back to it.
const DEFAULT_SPAN: DateSpan = TODAY_SPAN;
const PREV_MONTH = previousMonthIso(LATEST_ISO);
const PRESETS: Preset[] = [
  { key: "today", label: "Today", span: DEFAULT_SPAN },
  { key: "d7", label: "Last 7 days", span: { from: toIso(new Date(2026, SAMPLE_MAX.getMonth(), SAMPLE_MAX.getDate() - 6)), to: toIso(SAMPLE_MAX) } },
  { key: "mtd", label: "Month to date", span: MTD_SPAN },
  ...(PREV_MONTH.from >= "2026-01-01" ? [{ key: "pm", label: MONTHS[+PREV_MONTH.from.slice(5, 7) - 1], span: PREV_MONTH }] : []),
];
const rmShort = (v: number) => RM(Math.round(v));
const pts = (v: number) => `${Math.abs(v).toFixed(1)} points`;
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
// An item name that is too long for the bar chart (it cuts at 17 characters) is shortened in the middle, so the end that tells two sizes or deals apart
// stays on screen: "US Favourite Beef Pizza (Large)" becomes "US Favou… (Large)". The full name is in the tooltip.
const itemLabel = (name: string) => {
  if (name.length <= 17) return name;
  const m = /^(.*?)\s+(\([^)]*\)|\S+)$/.exec(name);
  if (!m) return name.slice(0, 16) + "…";
  const room = 17 - m[2].length - 2;
  return room >= 3 ? `${m[1].slice(0, room)}… ${m[2]}` : name.slice(0, 16) + "…";
};
// A change smaller than a tenth of a point or percent is "no change", so a flat figure is not painted red or green.
const flat = (n: number, unit: number) => Math.abs(n * unit) < 0.05;

type MapMetric = "sales" | "short" | "labour" | "checklists";
const METRICS: { key: MapMetric; label: string }[] = [
  { key: "sales", label: "Net sales" },
  { key: "short", label: "Food short" },
  { key: "labour", label: "Labour" },
  { key: "checklists", label: "Checklists" },
];
const METRIC_LEGEND: Record<MapMetric, { figure: string; hot: string }> = {
  sales: { figure: "Figure: net sales for the dates", hot: "" },
  short: { figure: "Figure: food short for the dates", hot: "Short more than the network average" },
  labour: { figure: "Figure: labour as a share of net sales", hot: `Over the ${LABOUR_TARGET}% target` },
  checklists: { figure: "Figure: checklist tasks done", hot: `Under the ${TREAMS_TARGET}% target` },
};

function Dashboard() {
  const { store, grnDocs, daysByOutlet, checklist, ensureRange, ensureLatest, load, salesVer } = useData();
  const router = useRouter();
  const go = (href: string) => () => router.push(href);
  // `want` is the dates the person picked; `span` is the dates the cards show. The cards change to the new dates once the days of those dates (and the dates
  // before them, for the change) have arrived, so a card is never drawn from half the days. The first time, the page waits (`ready`).
  const [want, setWant] = useState<DateSpan>(DEFAULT_SPAN);
  const [span, setSpan] = useState<DateSpan>(DEFAULT_SPAN);
  const [ready, setReady] = useState(false);
  const busy = ready && (want.from !== span.from || want.to !== span.to);
  const [dow, setDow] = useState<Dow>("all");
  const [region, setRegion] = useState<"all" | Region>("all");
  const [q, setQ] = useState("");
  // An outlet chosen on the map makes every card about that outlet.
  const [picked, setPicked] = useState("");
  const clearPick = useCallback(() => setPicked(""), []);
  const [metric, setMetric] = useState<MapMetric>("sales");
  const needle = q.trim().toLowerCase();
  const prev = previousSpan(span);
  // The real-file cards (Count & GRN, Uploads, Profit & loss, Food variance) read the days in the dates picked — and the days before them, for the
  // comparison — and nothing else, so only those days are read (after the latest week and each outlet's latest day, which the Outlets card needs).
  useEffect(() => {
    let alive = true;
    void (async () => {
      await ensureLatest();
      const before = previousSpan(want);
      // Whole half-months at both ends: Shopee commission and ads are spread over the days of a half-month by the sales of the days that are loaded, so a
      // half-month that is only partly loaded would give each day a slightly different share (the margin moved by 0.1 point).
      const first = before ? before.from : want.from;
      await ensureRange({ from: first ? periodOfDay(first).from : first, to: want.to ? periodOfDay(want.to).to : want.to });
      if (alive) {
        setSpan(want);
        setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [ensureLatest, ensureRange, want]);

  // The outlets the search and region let through, then the one picked on the map if there is one.
  const base = useMemo(() => OUTLETS.map((_, o) => o).filter((o) => (region === "all" || OUTLETS[o].region === region) && (!needle || (OUTLETS[o].name + " " + OUTLETS[o].area).toLowerCase().includes(needle))), [region, needle]);
  const pool = useMemo(() => (picked ? OUTLETS.map((_, o) => o).filter((o) => OUTLETS[o].name === picked) : base), [picked, base]);
  const poolNames = useMemo(() => new Set(pool.map((o) => OUTLETS[o].name.toLowerCase())), [pool]);
  const ov = useMemo(() => buildOverview(span, pool, dow, store, grnDocs, checklist), [span, pool, dow, store, grnDocs, checklist, salesVer]); // eslint-disable-line react-hooks/exhaustive-deps
  const metrics = useMemo(() => outletMetrics(span, dow), [span, dow, salesVer]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real files: Count & GRN, Outlets and Uploads. Outlets use the latest loaded day, the other two the dates chosen.
  const outlets = useMemo(() => outletRows(store, daysByOutlet).filter((r) => poolNames.has(r.name.toLowerCase())), [store, daysByOutlet, poolNames]);
  const okSet = useMemo(() => new Set(outlets.filter((r) => r.on).map((r) => r.ok)), [outlets]);
  const days = useMemo(() => dayRows(store, grnDocs).filter((r) => okSet.has(r.ok) && r.iso >= span.from && r.iso <= span.to), [store, grnDocs, okSet, span]);
  const withData = outlets.filter((r) => r.on);
  const crit = withData.filter((r) => r.status === "crit").length;
  const warn = withData.filter((r) => r.status === "warn").length;
  const good = withData.filter((r) => r.status === "good").length;
  const complete = days.filter((r) => r.complete).length;
  const nCount = days.filter((r) => r.counted).length;
  const nGrn = days.filter((r) => r.grn).length;
  const nDed = days.filter((r) => r.ded).length;
  // The last upload over every day of these outlets, read from the short copy of the days (the full days are not all loaded here).
  const lastKeys = useMemo(() => [...okSet].sort(), [okSet]);
  const last = useLastUpload(lastKeys);

  // The map shows the outlets that have data, for the figure chosen. An outlet the filters leave out is drawn as a small grey logo.
  const baseSet = useMemo(() => new Set(base), [base]);
  const avgShort = useMemo(() => {
    const open = metrics.filter((m) => m.open);
    return open.length ? open.reduce((s, m) => s + m.shortPct, 0) / open.length : 0;
  }, [metrics]);
  const pins: MapPin[] = useMemo(
    () =>
      outletLocations.flatMap((l, i) => {
        const m = metrics[i];
        // No pin when the outlet has no data yet, or when its position has not been found.
        if (l.lat === null || l.lng === null || m.sales === 0) return [];
        const out = !m.open || !baseSet.has(i);
        const v = metric === "sales" ? `RM ${compact(m.sales)}` : metric === "short" ? `−RM ${compact(m.short)}` : metric === "labour" ? `${m.labour.toFixed(0)}%` : `${m.treeams.toFixed(0)}%`;
        const hot = !out && (metric === "short" ? m.shortPct > avgShort * 1.25 : metric === "labour" ? m.labour > LABOUR_TARGET : metric === "checklists" ? m.treeams < TREAMS_TARGET : false);
        return [{ name: l.name, lat: l.lat, lng: l.lng, region: l.region, value: v, hot, empty: out, title: out ? `${l.name}: not in these filters` : `${l.name}: ${v}`, tip: out ? `${l.name} · not in these filters` : `${l.name} · ${v}` }];
      }),
    [metrics, metric, baseSet, avgShort],
  );

  const none = pool.length === 0;
  const dayNote = `${ov.days} ${ov.days === 1 ? "day" : "days"}`;
  const vs = ov.hasPrev && prev ? `against ${spanText(prev)}` : "no earlier dates to compare";
  const scope = picked || (region === "all" ? "all outlets" : REGION_LABEL[region]);

  const salesChange: Change | null = ov.sales.delta === null ? null : flat(ov.sales.delta, 100) ? { text: `no change ${vs}`, n: 0 } : { text: `${fmtDelta(ov.sales.delta)} ${vs}`, n: ov.sales.delta };
  const ptsChange = (n: number | null, what: string, good?: boolean): Change | null => (n === null ? null : flat(n, 1) ? { text: `${what ? what + " " : ""}no change on the dates before`, n: 0, good } : { text: `${what ? what + " " : ""}${n >= 0 ? "up" : "down"} ${pts(n)}${what ? "" : " on the dates before"}`, n, good });
  const marginChange = ptsChange(ov.pnl.marginPts, "margin");
  const foodKnown = ov.pnl.food > 0; // no cost of food yet means no gross profit to show
  const foodChange: Change | null = ov.food.delta === null ? null : flat(ov.food.delta, 100) ? { text: "no change on the dates before", n: 0, good: false } : { text: `${ov.food.delta >= 0 ? "up" : "down"} ${Math.abs(ov.food.delta * 100).toFixed(1)}% on the dates before`, n: ov.food.delta, good: false };
  const labourChange = ptsChange(ov.labour.ptsVsBefore, "", false);
  const treamsChange = ptsChange(ov.treeams.ptsVsBefore, "");

  const clearAll = () => {
    setWant(DEFAULT_SPAN);
    setDow("all");
    setRegion("all");
    setQ("");
    setPicked("");
  };

  const maxItem = ov.food.items[0]?.short || 1;
  const net = ov.sales.net;

  // Item sales: the POS receipts, read for the dates chosen (the item_sales_span function, from the day table). The outlet, region and search filters limit it
  // to those outlets; the days-of-the-week filter does not apply to it. The item data ends on the last day the receipt reports were uploaded.
  const itemFiltered = !!picked || region !== "all" || !!needle;
  const itemOutlets = useMemo(() => (itemFiltered ? outlets.map((r) => r.ok) : null), [itemFiltered, outlets]);
  const itemSales = useItemSalesSpan(span, prev, itemOutlets);
  const itemNow = itemSales.data;
  const itemDelta = itemNow && itemSales.before && itemSales.before.units > 0 ? (itemNow.units - itemSales.before.units) / itemSales.before.units : null;
  const itemChange: Change | null = itemDelta === null ? null : flat(itemDelta, 100) ? { text: `no change ${vs}`, n: 0 } : { text: `${fmtDelta(itemDelta)} ${vs}`, n: itemDelta };

  // The first time, wait for the days of the dates (the latest week and each outlet's latest day come first), so no card is drawn from half the days.
  if (!ready) return <PageSkeleton load={load} />;

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Every page at a glance for the dates you choose. Point at a chart to read it, click it to open the page." />

      <FilterBar
        active={[
          ...(picked ? [{ key: "picked", label: `Outlet: ${picked}`, onClear: clearPick }] : []),
          ...(region !== "all" ? [{ key: "region", label: `Region: ${REGION_LABEL[region]}`, onClear: () => setRegion("all") }] : []),
          ...(q ? [{ key: "q", label: `Search: “${q}”`, onClear: () => setQ("") }] : []),
          ...(want.from !== DEFAULT_SPAN.from || want.to !== DEFAULT_SPAN.to ? [{ key: "dates", label: `Dates: ${spanText(want)}`, onClear: () => setWant(DEFAULT_SPAN) }] : []),
          ...(dow !== "all" ? [{ key: "dow", label: dowText(dow), onClear: () => setDow("all") }] : []),
        ]}
        onClearAll={clearAll}
        summary={`${picked || `${pool.length} ${pool.length === 1 ? "outlet" : "outlets"}`} · ${spanText(span)} (${dayNote}) · ${vs}`}
        extra={
          <>
            <DateRangeFilter label="Dates" value={want} onChange={(v) => setWant(isOpen(v) ? DEFAULT_SPAN : v)} min={SAMPLE_MIN} max={SAMPLE_MAX} dow={dow} onDowChange={setDow} presets={PRESETS} />
            {busy ? (
              <span role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-muted-foreground">
                <LoadRing value={null} size={16} />
                Loading the days for these dates…
              </span>
            ) : null}
          </>
        }
      >
        <FilterSearch value={q} onChange={setQ} placeholder="Search outlets" />
        <FilterSelect boxed label="Region" value={region} onChange={(v) => setRegion(v as "all" | Region)} options={[{ value: "all", label: "All regions" }, ...(Object.keys(REGION_LABEL) as Region[]).map((r) => ({ value: r, label: REGION_LABEL[r] }))]} />
      </FilterBar>

      {none ? (
        <div className="rounded-xl bg-card px-4 py-12 text-center shadow-sm ring-1 ring-foreground/10">
          <p className="font-semibold">No outlets match these filters</p>
          <button type="button" onClick={clearAll} className="mt-3 text-sm text-primary underline-offset-2 hover:underline">Clear filters</button>
        </div>
      ) : (
        <>
          <section aria-label="Map and sales" className="grid gap-4 lg:grid-cols-12">
            <div className="flex lg:col-span-7">
              <OutletMap
                title="Outlets on the map"
                pins={pins}
                selected={picked}
                onSelect={(name) => setPicked((p) => (p === name ? "" : name))}
                onClear={clearPick}
                extra={<FilterSelect boxed label="Figure" value={metric} onChange={setMetric} options={METRICS.map((m) => ({ value: m.key, label: m.label }))} />}
                legend={[
                  { label: METRIC_LEGEND[metric].figure, swatch: "figure" },
                  ...(METRIC_LEGEND[metric].hot ? [{ label: METRIC_LEGEND[metric].hot, swatch: "hot" as const }] : []),
                  { label: "Not open or not in the filters", swatch: "empty" },
                  { label: "Chosen outlet", swatch: "selected" },
                ]}
                help="Click an outlet to make every card about it, click it again to show all."
              />
            </div>
            <OverviewCard
              sample
              className="lg:col-span-5"
              title="Sales by outlet"
              href="/sales/by-outlet"
              value={rmShort(net)}
              label={`net sales, ${dayNote}`}
              change={salesChange}
              note={`For ${scope}`}
              visual={<SalesArea data={ov.sales.daily} label={`Net sales each day for ${ov.sales.daily.length} days.`} onOpen={go("/sales/by-outlet")} />}
              rows={ov.sales.top.length > 1 ? ov.sales.top.map((t, i) => ({ key: t.name, label: t.name, figure: rmShort(t.net), share: (t.net / (ov.sales.top[0].net || 1)) * 100, tone: i === 0 ? "primary" : "muted" })) : undefined}
              linkText="Open sales by outlet"
            />
          </section>

          <section aria-label="Every page" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <OverviewCard
              sample
              title="Sales by channel"
              href="/sales/by-channel"
              value={`${ov.channels[0].share.toFixed(0)}%`}
              label={`from ${CHANNELS.find((c) => c.key === ov.channels[0].key)!.short}, the biggest channel`}
              note="Share of net sales by channel"
              visual={
                <Ring
                  unit="net sales"
                  total={`RM ${compact(net)}`}
                  label="Net sales by channel"
                  onOpen={go("/sales/by-channel")}
                  fmt={(v) => `RM ${compact(v)}`}
                  slices={ov.channels.map((c) => {
                    const ch = CHANNELS.find((x) => x.key === c.key)!;
                    return { key: c.key, label: ch.short, value: Math.round(c.net), color: ch.color, node: <ChannelLogo channel={ch} size="chip" /> };
                  })}
                />
              }
              linkText="Open sales by channel"
            />
            <OverviewCard
              title="Item sales"
              href="/sales/items"
              value={itemNow ? itemUnits(itemNow.units) : "–"}
              label={`units sold, ${dayNote}`}
              change={itemChange}
              note={`For ${picked || (itemFiltered ? `${pool.length} ${pool.length === 1 ? "outlet" : "outlets"}` : "all outlets")}, from the POS receipts.${dow !== "all" ? " The days of the week filter does not apply here." : ""} The items with the most sales:`}
              empty={itemSales.error ? `Item sales could not be loaded: ${itemSales.error}` : !itemNow ? "Loading item sales…" : undefined}
              visual={
                itemNow ? (
                  <HBars
                    label={`The ${itemNow.items.length} items with the most net sales for these dates: ${itemNow.items.map((t) => `${t.name} RM ${compact(t.n)}`).join(", ")}.`}
                    domain={(itemNow.items[0]?.n || 1) * 1.05}
                    hint="Click to open Item sales"
                    valueTitle="Net sales (RM)"
                    nameTitle="Item"
                    legend={[{ color: "var(--primary)", label: "Net sales (RM)" }]}
                    onOpen={go("/sales/items")}
                    rows={itemNow.items.map((t, i) => ({
                      key: t.name,
                      label: itemLabel(t.name),
                      value: t.n,
                      text: `RM ${compact(t.n)}`,
                      color: i === 0 ? "var(--primary)" : "var(--muted-foreground)",
                      tip: [["Item", t.name], ["Net sales", rmShort(t.n)], ["Units sold", itemUnits(t.u)], ["Of item sales", `${itemNow.net ? Math.round((t.n / itemNow.net) * 100) : 0}%`]],
                    }))}
                  />
                ) : undefined
              }
              linkText="Open item sales"
            />
            <OverviewCard
              sample
              title="Profit & loss"
              href="/pnl"
              value={foodKnown ? rmShort(ov.pnl.gross) : "–"}
              label={foodKnown ? `gross profit, ${ov.pnl.margin.toFixed(1)}% margin` : "gross profit, waiting for the cost of food"}
              change={foodKnown ? marginChange : undefined}
              note={foodKnown ? "Net sales less platform fees and the cost of food. Labour and overheads are not in yet." : "Needs the GRN and the stock count, which are not read here yet. Net sales and platform fees below are real."}
              visual={
                <Waterfall
                  label={foodKnown ? `Net sales ${rmShort(net)}, less fees ${rmShort(ov.pnl.fees)}, less the cost of food ${rmShort(ov.pnl.food)}, leaves gross profit ${rmShort(ov.pnl.gross)}.` : `Net sales ${rmShort(net)}, less fees ${rmShort(ov.pnl.fees)}.`}
                  onOpen={go("/pnl")}
                  rows={foodKnown
                    ? [
                        { name: "Net sales", range: [0, net], text: `RM ${compact(net)}`, share: 100, color: "var(--muted-foreground)" },
                        { name: "Fees", range: [net - ov.pnl.fees, net], text: `−RM ${compact(ov.pnl.fees)}`, share: ov.pnl.feesPct, color: "var(--muted-foreground)" },
                        { name: "Food", range: [ov.pnl.gross, net - ov.pnl.fees], text: `−RM ${compact(ov.pnl.food)}`, share: ov.pnl.foodPct, color: "var(--muted-foreground)" },
                        { name: "Gross profit", range: [0, ov.pnl.gross], text: `RM ${compact(ov.pnl.gross)}`, share: ov.pnl.margin, color: "var(--primary)" },
                      ]
                    : [
                        { name: "Net sales", range: [0, net], text: `RM ${compact(net)}`, share: 100, color: "var(--muted-foreground)" },
                        { name: "Fees", range: [net - ov.pnl.fees, net], text: `−RM ${compact(ov.pnl.fees)}`, share: ov.pnl.feesPct, color: "var(--muted-foreground)" },
                      ]}
                />
              }
              linkText="Open profit & loss"
            />
            <OverviewCard
              sample
              title="Food variance"
              href="/variance"
              value={<span className={signTone(-ov.food.short)}>{ov.food.short ? `−${rmShort(ov.food.short)}` : rmShort(0)}</span>}
              label={`short, ${ov.food.shortPct.toFixed(1)}% of sales`}
              change={foodChange}
              note={`${ov.food.repeated} ${ov.food.repeated === 1 ? "pair is" : "pairs are"} repeatedly short. The items short most:`}
              visual={
                <HBars
                  label={`The ${ov.food.items.length} items short most, ${ov.food.items.map((i) => `${i.name} ${rmShort(i.short)}`).join(", ")}.`}
                  domain={maxItem * 1.05}
                  hint="Click to open Food variance"
                  valueTitle="Short (RM)"
                  nameTitle="Item"
                  legend={[{ color: "var(--danger)", label: "Short (RM)" }]}
                  onOpen={go("/variance")}
                  rows={ov.food.items.map((t) => ({ key: t.name, label: t.name, value: t.short, text: `−RM ${compact(t.short)}`, color: "var(--danger)", tip: [["Short", `−${rmShort(t.short)}`], ["Of all short", `${ov.food.short ? Math.round((t.short / ov.food.short) * 100) : 0}%`]] }))}
                />
              }
              linkText="Open food variance"
            />
            <OverviewCard
              title="Count & GRN"
              href="/discipline"
              value={days.length ? `${complete} of ${days.length}` : "–"}
              label="outlet days with every check"
              note="Stock count and POS deductions, with the days a GRN was uploaded, from the files uploaded"
              empty={days.length ? undefined : "No uploaded outlet days fall in these dates for these outlets."}
              visual={
                <HBars
                  label={`Checks over ${days.length} loaded outlet days: stock count ${nCount}, POS deductions ${nDed}, and a GRN uploaded on ${nGrn} (a delivery record, not a check).`}
                  domain={100}
                  hint="Click to open Count & GRN"
                  valueTitle="Outlet days with the check done (% of days)"
                  nameTitle="Check"
                  legend={[{ color: "var(--success)", label: "Done on every day" }, { color: "var(--warning)", label: "Missing on some days" }, { color: "var(--muted-foreground)", label: "GRN uploaded (a delivery record)" }]}
                  onOpen={go("/discipline")}
                  rows={[
                    { key: "c", label: "Stock count", value: (nCount / (days.length || 1)) * 100, text: `${nCount} of ${days.length} days`, color: nCount === days.length ? "var(--success)" : "var(--warning)" },
                    { key: "g", label: "GRN uploaded", value: (nGrn / (days.length || 1)) * 100, text: `${nGrn} of ${days.length} days`, color: "var(--muted-foreground)" },
                    { key: "d", label: "POS deductions", value: (nDed / (days.length || 1)) * 100, text: `${nDed} of ${days.length} days`, color: nDed === days.length ? "var(--success)" : "var(--warning)" },
                  ]}
                />
              }
              linkText="Open count & GRN"
            />
            <OverviewCard
              title="Outlets"
              href="/outlets"
              value={`${withData.length} of ${outlets.length}`}
              label="outlets with data"
              note="Status of each outlet on its latest loaded day"
              visual={
                <Ring
                  unit="outlets"
                  total={String(outlets.length)}
                  label={`Outlet status: ${crit} critical, ${warn} short, ${good} on target, ${outlets.length - withData.length} with no data.`}
                  onOpen={go("/outlets")}
                  slices={[
                    { key: "crit", label: "Critical", value: crit, color: "var(--danger)" },
                    { key: "warn", label: "Short", value: warn, color: "var(--warning)" },
                    { key: "good", label: "On target", value: good, color: "var(--success)" },
                    { key: "none", label: "No data yet", value: outlets.length - withData.length, color: "var(--muted-foreground)" },
                  ]}
                />
              }
              linkText="Open outlets"
            />
            <OverviewCard
              sample
              title="Labour vs sales"
              href="/labor"
              value={`${ov.labour.pct.toFixed(1)}%`}
              label={`of net sales, target under ${LABOUR_TARGET}%`}
              change={labourChange}
              note={`${ov.labour.over} of ${ov.labour.of} ${ov.labour.of === 1 ? "outlet is" : "outlets are"} over the target. Overtime is ${ov.labour.ot.toFixed(1)}% of hours.`}
              visual={<TargetLine data={ov.labour.daily} target={LABOUR_TARGET} name="Labour share" label={`Labour as a share of net sales each day against the ${LABOUR_TARGET} percent target.`} onOpen={go("/labor")} />}
              linkText="Open labour vs sales"
            />
            <OverviewCard
              sample
              title="Treeams checklists"
              href="/treeams"
              value={`${ov.treeams.pct.toFixed(1)}%`}
              label={`of tasks done, target ${TREAMS_TARGET}%`}
              change={treamsChange}
              note={`${ov.treeams.under} of ${ov.treeams.of} ${ov.treeams.of === 1 ? "outlet is" : "outlets are"} under the target`}
              visual={
                <HBars
                  label={`Tasks done for each checklist against the ${TREAMS_TARGET} percent target.`}
                  domain={100}
                  target={{ value: TREAMS_TARGET, text: `Target ${TREAMS_TARGET}%` }}
                  hint="Click to open Treeams"
                  valueTitle="Tasks done (% of tasks)"
                  nameTitle="Checklist"
                  legend={[{ color: "var(--primary)", label: "Under the target" }, { color: "var(--muted-foreground)", label: "On target" }, { color: "var(--muted-foreground)", shape: "dash", label: `Target ${TREAMS_TARGET}%` }]}
                  onOpen={go("/treeams")}
                  rows={ov.treeams.byType.map((t) => ({ key: t.type, label: t.label, value: t.pct, text: `${t.pct.toFixed(0)}%`, color: t.pct < TREAMS_TARGET ? "var(--primary)" : undefined, tip: [["Tasks done", `${t.pct.toFixed(1)}%`], ["Target", `${TREAMS_TARGET}%`]] }))}
                />
              }
              linkText="Open treeams"
            />
            <OverviewCard
              title="Upload data"
              href="/upload"
              value={String(days.length)}
              label={days.length === 1 ? "outlet day loaded in these dates" : "outlet days loaded in these dates"}
              note={last?.upAt ? `Last upload ${when(last.upAt)}${last.upBy ? ` by ${last.upBy}` : ""}` : last === undefined ? "Reading the last upload…" : "Nothing uploaded in these dates yet"}
              rows={[
                { key: "o", label: "Outlets with files", figure: `${okSet.size} of ${outlets.length}`, share: outlets.length ? (okSet.size / outlets.length) * 100 : 0, tone: "muted" },
                { key: "c", label: "Days with every check", figure: `${complete} of ${days.length}`, share: days.length ? (complete / days.length) * 100 : 0, tone: complete === days.length ? "success" : "warning" },
              ]}
              linkText="Go to upload"
            />
          </section>
          {SHOW_SAMPLE ? <p className="text-xs text-muted-foreground">Cards marked Sample data use generated figures until their reports are loaded. Count &amp; GRN, Outlets and Upload data use the real files.</p> : null}
        </>
      )}
    </>
  );
}

// Not wrapped in withSalesVersion: that gives the page a new key whenever the sales change, which starts the page again and loses the dates picked. The Dashboard
// reads days as the dates change, so sales arrive while it is open. It uses `salesVer` in the results it remembers instead.
export default Dashboard;
