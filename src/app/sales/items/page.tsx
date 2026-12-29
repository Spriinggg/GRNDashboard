"use client";

import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, ChevronRight, Gift, Info, Layers, Receipt, Scale, Store } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ChannelLogo } from "@/components/channel-parts";
import { BasketTrend, CAT_METRICS, CATEGORY_COLORS, CategoryBars, CategoryStack, Change, ItemMonths, Likely, PartnerList, PartnerScatter, TopItems, type CatMetric, type Measure, type PartnerSort } from "@/components/item-sales-charts";
import { DateRangeFilter } from "@/components/date-range-filter";
import type { Preset } from "@/components/dashboard-parts";
import { FilterSearchSelect, FilterSelect, type SelectOption } from "@/components/filter-select";
import { Kpis } from "@/components/kpi-strip";
import { useData } from "@/components/data-provider";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/page-skeleton";
import { Chip, FilterBar, FilterSearch } from "@/components/sales-ui";
import { SortHead, TablePagination } from "@/components/table-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableView } from "@/hooks/use-table-view";
import { NO_SPAN, fromIso, isOpen, spanText, type DateSpan } from "@/lib/date-span";
import { todayIso } from "@/lib/today";
import { CHANNELS } from "@/lib/channel-mock";
import { ITEM_CHANNELS, ITEM_SALES_READY, SHOW_DUMMY, groupOf, mergeItemSales, monthEnd, monthLong, monthShort, monthStart, monthTicksOf, rm, short, qty, rmShort, rmu, spanToRange, sum, units, useBaskets, useItemSales } from "@/lib/item-sales";
import type { ItemChannel, ItemRow, ItemSalesData } from "@/lib/item-sales";
import { cn } from "@/lib/utils";

type Status = "all" | "selling" | "stopped";
const OTHER = "All other items";
type Show = "10" | "25" | "50" | "all" | "bottom";
const SHOW: { value: Show; label: string }[] = [
  { value: "10", label: "Top 10" },
  { value: "25", label: "Top 25" },
  { value: "50", label: "Top 50" },
  { value: "all", label: "All items" },
  { value: "bottom", label: "Bottom 10" },
];

type ChannelChoice = "all" | ItemChannel;
const CHANNEL_KEY = { pos: "walkin", app: "app", grab: "grab", shopee: "shopee", panda: "panda" } as const;

// The channel filter. Every channel is listed, so a person sees which ones will come; one with no item file yet says "Not loaded" and, if picked,
// the page says so in words (see ItemSalesPage) instead of showing an empty chart.
function ChannelFilter({ value, onChange, loaded }: { value: ChannelChoice; onChange: (v: ChannelChoice) => void; loaded: ItemChannel[] }) {
  const options: SelectOption<ChannelChoice>[] = [
    { value: "all", label: "All channels", meta: `${loaded.length} of ${ITEM_CHANNELS.length} loaded` },
    ...ITEM_CHANNELS.map((c) => ({
      value: c.key as ChannelChoice,
      label: c.label,
      icon: <ChannelLogo channel={CHANNELS.find((x) => x.key === CHANNEL_KEY[c.key])!} size="chip" showName={false} />,
      meta: loaded.includes(c.key) ? undefined : "Not loaded",
    })),
  ];
  return <FilterSelect boxed label="Channel" value={value} onChange={onChange} options={options} />;
}

// The page when Supabase is not connected (ITEM_SALES_READY is false, for example npm run dev with no .env): the notice, and every section as an empty card
// with its name, so the layout is visible and nothing on it can be mistaken for a figure.
function NotImplemented() {
  const sections = [
    { title: "Ranked items", text: "The best and weakest sellers of a category, by net sales or units." },
    { title: "Category performance", text: "Net sales or units by month, stacked by category, with the scorecard under it." },
    { title: "What customers buy with it", text: "The items that share a bill with the item picked, and whether the pairing is real or only popular." },
    { title: "All items", text: "Every item with its figures for each month." },
  ];
  return (
    <>
      <div role="status" className="flex items-start gap-3 rounded-xl border border-warning/50 bg-warning-soft p-4">
        <Info aria-hidden className="mt-0.5 size-5 shrink-0" />
        <div>
          <p className="font-semibold">Supabase is not connected</p>
          <p className="text-sm">Item sales are read from the receipts saved in Supabase, which is not connected here, so there are no figures on this page.</p>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {sections.map((x) => (
          <Card key={x.title} className="gap-1 p-6 shadow-sm">
            <h2 className="text-base font-semibold">{x.title}</h2>
            <p className="text-xs text-muted-foreground">{x.text}</p>
            <p className="mt-6 py-10 text-center text-sm text-muted-foreground">No data yet.</p>
          </Card>
        ))}
      </div>
    </>
  );
}

export default function ItemSalesPage() {
  const { byChannel, error, ready } = useItemSales();
  const { load } = useData();
  const [channel, setChannel] = useState<ChannelChoice>("all");
  const loaded = useMemo(() => ITEM_CHANNELS.map((c) => c.key).filter((k) => byChannel[k]), [byChannel]);
  // The figures on the page: the channel picked, or every loaded channel added together.
  const data = useMemo<ItemSalesData | null>(() => {
    const list = (channel === "all" ? loaded : [channel]).map((k) => byChannel[k]).filter((d): d is ItemSalesData => !!d);
    return list.length ? mergeItemSales(list) : null;
  }, [byChannel, channel, loaded]);
  // Four groups: Pizza, Sides (also solo meals, drinks, desserts and add-ons), Pasta, and Combos and deals. Every group is in every category slicer.
  const grouped = useMemo(() => (data ? { items: data.items.map((it): ItemRow => ({ ...it, category: groupOf(it.category), sub: it.category })) } : null), [data]);
  const picked = ITEM_CHANNELS.find((c) => c.key === channel);
  const source = channel === "all" ? (loaded.length > 1 ? "every loaded channel" : "the Zeoniq receipts") : channel === "pos" ? "the Zeoniq receipts" : picked!.label;
  // While the item sales are still being read, the same page skeleton and loading ring as the other pages.
  if (!error && !ready && (ITEM_SALES_READY || SHOW_DUMMY)) return <PageSkeleton load={load} />;
  return (
    <>
      <PageHeader
        title="Item sales"
        subtitle={
          <>
            {ITEM_SALES_READY ? `What sold, item by item, in the 46 HQ outlets: net sales and units for each month, from ${source}.` : "What sold, item by item, in the 46 HQ outlets. Supabase is not connected."}
            {data?.sample ? <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-foreground">Sample data</span> : null}
          </>
        }
      />
      {!ITEM_SALES_READY && !SHOW_DUMMY ? (
        <NotImplemented />
      ) : error ? (
        <Card className="p-6">
          <p className="font-semibold">The item sales could not be read</p>
          <p className="text-sm text-muted-foreground">{error}. Check that you are signed in and that the item sales tables exist in Supabase.</p>
        </Card>
      ) : !data || !grouped ? (
        <>
          <FilterBar active={[{ key: "ch", label: `Channel: ${picked?.label ?? ""}`, onClear: () => setChannel("all") }]} onClearAll={() => setChannel("all")}>
            <ChannelFilter value={channel} onChange={setChannel} loaded={loaded} />
          </FilterBar>
          <Card className="p-6">
            <p className="font-semibold">{picked?.label} item sales are not loaded yet</p>
            <p className="text-sm text-muted-foreground">
              This channel has no item file yet. Its item parser is a card under Items in Other channels on Upload data, and it will show here as soon as its first files are uploaded. Choose All channels or POS (Zeoniq) to see the items that are loaded.
            </p>
          </Card>
        </>
      ) : (
        <ItemSales key={channel} months={data.months} items={grouped.items} outlets={data.outlets} channel={channel} onChannel={setChannel} loaded={loaded} />
      )}
    </>
  );
}

// How to read the figures, under the table of all items. Plain words, one short idea for each icon, no figures that change with the data.
const READ_NOTES: { icon: typeof Receipt; title: string; text: string }[] = [
  { icon: Receipt, title: "Net sales", text: "What customers paid for the item, after discounts and before SST and service charge." },
  { icon: Scale, title: "A little lower than Zeoniq sales", text: "Zeoniq counts every line on a bill. This page leaves out takeaway packaging (about 3% of net sales) and a few names that are not menu items, such as tumblers and delivery fees. Add them back and the totals match to the sen." },
  { icon: Gift, title: "Units but RM 0", text: "The item came inside a combo or a deal, or it was free. The price is on the combo line, so the combo carries the ringgit and the item carries the units. Sugar choices such as Less sugar show as RM 0 too." },
  { icon: Store, title: "46 HQ outlets only", text: "Outlets outside the 46 HQ outlets, the Singapore outlets and Manhattan Fish Market are not counted here." },
  { icon: Layers, title: "One row for each dish", text: "The till can spell one dish in several ways. The spellings are joined, so a dish and its size show as one row." },
  { icon: CalendarDays, title: "Monthly figures", text: "The figures are for whole months. If you pick a date range, any month it touches is counted in full." },
];

function HowToRead({ first, last }: { first: string; last: string }) {
  return (
    <Card aria-labelledby="how-to-read" className="gap-5 p-6 shadow-sm">
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
          <BookOpen className="size-4.5" />
        </span>
        <div>
          <h2 id="how-to-read" className="text-base font-semibold">
            How to read these figures
          </h2>
          <p className="text-xs text-muted-foreground">From the Zeoniq receipts of the 46 HQ outlets, {monthLong(first)} to {monthLong(last)}.</p>
        </div>
      </div>
      <ul className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        {READ_NOTES.map((n) => (
          <li key={n.title} className="flex gap-3">
            <span aria-hidden className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <n.icon className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold">{n.title}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{n.text}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ItemSales({ months, items, outlets, channel, onChannel, loaded }: { months: string[]; items: ItemRow[]; outlets: number; channel: ChannelChoice; onChannel: (c: ChannelChoice) => void; loaded: ItemChannel[] }) {
  const last = months.length - 1;
  // Dates are picked on a calendar, but the figures are monthly, so the dates snap to whole months.
  // The page opens on the current month, as the other sales pages open on today. The data is saved month by month, so when the current month has
  // no receipts yet (a new month) it opens on the newest month that has, and "Clear" goes back to it.
  const currentMonth = todayIso().slice(0, 7);
  const openMonth = months.includes(currentMonth) ? currentMonth : months[last];
  const defaultSpan = useMemo<DateSpan>(() => ({ from: monthStart(openMonth), to: monthEnd(openMonth) }), [openMonth]);
  const [span, setSpan] = useState<DateSpan>(defaultSpan);
  const isDefault = span.from === defaultSpan.from && span.to === defaultSpan.to;
  const [from, to] = useMemo(() => spanToRange(span, months), [span, months]);
  const [measure, setMeasure] = useState<Measure>("net");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  // The category chart has its own metric. "Rank by" and "Show" drive the ranked list and the table.
  const [cm, setCm] = useState<CatMetric>("net");
  const [show, setShow] = useState<Show>("10");
  // Drill-down of the chart: all categories, then the items of one category, then one item (DESIGN.md 6.5).
  const [drilled, setDrilled] = useState(false);
  const [drillItem, setDrillItem] = useState<string | null>(null);
  const [picked, setPicked] = useState("");
  // In the "What customers buy with it" card: the partner picked for a closer look, and how the partners are sorted.
  const [pair, setPair] = useState("");
  const [psort, setPsort] = useState<PartnerSort>("together");
  const baskets = useBaskets();

  // Table toolbar: narrows the table only (DESIGN.md 6.3). Its dates stay inside the page's dates.
  const [tq, setTq] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [size, setSize] = useState("all");
  const [tspan, setTspan] = useState<DateSpan>(NO_SPAN);
  const [tFrom, tTo] = useMemo(() => {
    if (isOpen(tspan)) return [from, to];
    const [a, b] = spanToRange(tspan, months);
    const f = Math.max(from, a);
    const t = Math.min(to, b);
    return f <= t ? [f, t] : [from, to];
  }, [tspan, months, from, to]);

  const categories = useMemo(() => {
    const t = new Map<string, number>();
    for (const it of items) t.set(it.category, (t.get(it.category) ?? 0) + sum(it.n, 0, last));
    return [...t.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [items, last]);
  const sizes = useMemo(() => [...new Set(items.map((i) => i.size).filter(Boolean))], [items]);
  const [view, setView] = useState(categories[0] ?? "");

  // Everything the page's own filters leave in, with its totals for the months chosen.
  const base = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items
      .filter((it) => (cat === "all" || it.category === cat) && (!needle || (it.name + " " + it.sku).toLowerCase().includes(needle)))
      .map((it) => ({ it, net: sum(it.n, from, to), u: sum(it.u, from, to) }))
      .filter((r) => r.u > 0 || r.net > 0);
  }, [items, cat, q, from, to]);
  const totNet = base.reduce((s, r) => s + r.net, 0);
  const totUnits = base.reduce((s, r) => s + r.u, 0);
  const val = (r: { net: number; u: number }) => (measure === "net" ? r.net : r.u);
  const totVal = measure === "net" ? totNet : totUnits;
  const topItem = [...base].sort((a, b) => val(b) - val(a))[0];

  // Each category's net sales and units in every month, from the items the page filters leave in.
  const perCat = useMemo(() => {
    const net: Record<string, number[]> = {};
    const u: Record<string, number[]> = {};
    for (const c of categories) {
      net[c] = months.map(() => 0);
      u[c] = months.map(() => 0);
    }
    for (const r of base)
      months.forEach((_, i) => {
        net[r.it.category][i] += r.it.n[i] ?? 0;
        u[r.it.category][i] += r.it.u[i] ?? 0;
      });
    return { net, u };
  }, [base, categories, months]);
  const shownMonths = months.slice(from, to + 1);
  // One month only: a stacked column would be a single lonely column, so the chart shows a plain bar for each category instead.
  const oneMonth = shownMonths.length === 1;
  // Only categories that sold something in the months chosen are drawn and listed.
  const liveCats = categories.filter((c) => perCat.net[c].slice(from, to + 1).some((v) => v > 0));
  const viewCat = liveCats.includes(view) ? view : (liveCats[0] ?? "");

  // The ranked list for the category in view: the best sellers, the weakest, or every item.
  const rankedAll = useMemo(() => base.filter((r) => r.it.category === viewCat).sort((a, b) => val(b) - val(a)), [base, viewCat, measure]); // eslint-disable-line react-hooks/exhaustive-deps
  const catTotal = rankedAll.reduce((s, r) => s + val(r), 0);
  const rankedRows = (show === "all" ? rankedAll : show === "bottom" ? rankedAll.slice(-10) : rankedAll.slice(0, +show)).map((r) => ({ name: r.it.name, value: val(r), share: catTotal ? val(r) / catTotal : 0, rank: rankedAll.indexOf(r) + 1, rpu: r.u && r.net ? r.net / r.u : 0 }));
  const showLabel = show === "all" ? `All ${rankedAll.length} ${viewCat}` : `${SHOW.find((o) => o.value === show)!.label} ${viewCat}`;

  // One series of figures for a metric, over the months shown. `monthNet` is the whole the share is taken of.
  const toSeries = (net: number[], u: number[], monthNet: number[]): (number | null)[] =>
    months
      .map((_, i) => {
        if (cm === "net") return net[i];
        if (cm === "units") return u[i];
        return monthNet[i] ? (net[i] / monthNet[i]) * 100 : null;
      })
      .slice(from, to + 1);
  const allMonthNet = months.map((_, i) => categories.reduce((s2, c) => s2 + perCat.net[c][i], 0));
  const chartValues = Object.fromEntries(liveCats.map((c) => [c, toSeries(perCat.net[c], perCat.u[c], allMonthNet)]));

  // Level 2 of the drill-down: the biggest items of the category in view, and the rest as one series.
  const catItems = useMemo(() => base.filter((r) => r.it.category === viewCat).sort((a, b) => b.net - a.net), [base, viewCat]);
  const topN = catItems.slice(0, 6);
  const rest = catItems.slice(6);
  const itemNames = [...topN.map((r) => r.it.name), ...(rest.length ? [OTHER] : [])];
  const itemValues = (() => {
    const total = perCat.net[viewCat] ?? months.map(() => 0);
    const sumOf = (list: typeof catItems, pick: (it: ItemRow) => number[]) => months.map((_, i) => list.reduce((s2, r) => s2 + (pick(r.it)[i] ?? 0), 0));
    const out: Record<string, (number | null)[]> = {};
    for (const r of topN) out[r.it.name] = toSeries(r.it.n, r.it.u, total);
    if (rest.length) out[OTHER] = toSeries(sumOf(rest, (it) => it.n), sumOf(rest, (it) => it.u), total);
    return out;
  })();
  const level = drillItem ? 2 : drilled ? 1 : 0;
  const itemRow = drillItem ? (items.find((i) => i.name === drillItem) ?? null) : null;
  const pickCategory = (c: string) => {
    setView(c);
    setDrilled(true);
    selectItem("");
  };
  // One item at a time is selected, and every card follows it: the chart opens on it, the table narrows to it and "What customers buy with it" shows its
  // bills. The ranked list, the chart's item slicer, a chart column and the bill card's own item box all come here. An empty name clears it.
  const selectItem = (name: string) => {
    if (name === OTHER) return;
    if (!name) {
      if (tq && tq === drillItem) setTq("");
      setDrillItem(null);
      return;
    }
    const it = items.find((i) => i.name === name);
    if (it) {
      setView(it.category);
      setDrilled(true);
      setDrillItem(name);
      setTq(name);
    }
    setPicked(name);
  };
  const pickItem = selectItem;
  const up = () => {
    if (drillItem) selectItem("");
    else setDrilled(false);
  };
  // Escape goes up one level, unless a menu or the calendar is open (it closes first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !level) return;
      if (document.querySelector("[data-popup-open]") || (e.target instanceof HTMLElement && /INPUT|TEXTAREA/.test(e.target.tagName))) return;
      up();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // The scorecard: one row for each category, with the last month shown against the month before it.
  const scoreRows = liveCats.map((c) => {
    const net = sum(perCat.net[c], from, to);
    const u = sum(perCat.u[c], from, to);
    return { c, net, u, rpu: u ? net / u : 0, share: totNet ? net / totNet : 0, now: perCat.net[c][to], before: to > from ? perCat.net[c][to - 1] : 0 };
  });

  const lastLabel = monthLong(months[to]);

  // The table works on its own dates inside the page's dates.
  const tableAllNet = useMemo(() => base.reduce((s, { it }) => s + sum(it.n, tFrom, tTo), 0), [base, tFrom, tTo]);
  const tableRows = useMemo(() => {
    const needle = tq.trim().toLowerCase();
    return base
      .map(({ it }) => ({ it, net: sum(it.n, tFrom, tTo), u: sum(it.u, tFrom, tTo) }))
      .filter((r) => r.u > 0 || r.net > 0)
      .filter(({ it }) => {
        if (needle && !(it.name + " " + it.sku).toLowerCase().includes(needle)) return false;
        if (size !== "all" && it.size !== size) return false;
        const now = it.u[tTo] > 0;
        if (status === "selling" && !now) return false;
        if (status === "stopped" && now) return false;
        return true;
      });
  }, [base, tq, size, status, tFrom, tTo]);
  const tDates = !isOpen(tspan);
  const tNarrowed = !!tq || status !== "all" || size !== "all" || tDates;
  const clearTable = () => {
    setTq("");
    setStatus("all");
    setSize("all");
    setTspan(NO_SPAN);
  };
  const tableNet = tableRows.reduce((s, r) => s + r.net, 0);
  const tableUnits = tableRows.reduce((s, r) => s + r.u, 0);
  const tMonths = months.slice(tFrom, tTo + 1);
  const rowMax = (it: ItemRow) => Math.max(1, ...tMonths.map((_, i) => (measure === "net" ? it.n[tFrom + i] : it.u[tFrom + i]) ?? 0));

  const tv = useTableView(tableRows, {
    pageSize: 10,
    resetKey: `${tFrom}|${tTo}|${measure}|${cat}|${q}|${tq}|${status}|${size}`,
    sorts: {
      name: (r) => r.it.name,
      category: (r) => r.it.category,
      net: (r) => r.net,
      units: (r) => r.u,
      avg: (r) => (r.u ? r.net / r.u : 0),
      share: (r) => r.net,
      ...Object.fromEntries(months.map((_, i) => [`m${i}`, (r: (typeof tableRows)[number]) => (measure === "net" ? r.it.n[i] : r.it.u[i]) ?? 0])),
    },
  });
  // The ranking number follows the default order (biggest first), not the page.
  const rank = useMemo(() => new Map([...tableRows].sort((a, b) => b.net - a.net).map((r, i) => [r.it.sku + r.it.name, i + 1])), [tableRows]);

  // Written as dates, the same way as every other date filter (the figures are monthly, so a month runs from its first to its last day).
  const label = (a: number, b: number) => spanText({ from: monthStart(months[a]), to: monthEnd(months[b]) });
  const rangeLabel = label(from, to);
  const tLabel = label(tFrom, tTo);

  // Quick dates inside the calendar, as on the other sales pages: the current month, year to date, then each earlier month, newest first.
  const monthPresets = (a: number, b: number): Preset[] => {
    const whole = (m: string) => ({ from: monthStart(m), to: monthEnd(m) });
    const out: Preset[] = [{ key: "cur", label: `${months.includes(currentMonth) ? "Current month" : "Latest month"} (${monthShort(openMonth)})`, span: defaultSpan }];
    // From the first month of the newest year. In January that is the current month, so there is no separate button.
    const y = months.findIndex((m, i) => i >= a && m.slice(0, 4) === months[b].slice(0, 4));
    if (b > y) out.push({ key: "ytd", label: "Year to date", span: { from: monthStart(months[y]), to: monthEnd(months[b]) } });
    for (let i = b; i >= a; i--) if (months[i] !== openMonth) out.push({ key: months[i], label: `${monthLong(months[i])}`, span: whole(months[i]) });
    return out;
  };
  const presets = useMemo(() => monthPresets(0, last), [months, last]); // eslint-disable-line react-hooks/exhaustive-deps
  const tablePresets = useMemo(() => monthPresets(from, to).filter((p) => p.span.from >= monthStart(months[from]) && p.span.to <= monthEnd(months[to])), [months, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const bounds = (a: number, b: number) => ({ min: fromIso(monthStart(months[a])), max: fromIso(monthEnd(months[b])) });
  const page = bounds(0, last);
  const inner = bounds(from, to);
  // The table follows the page dates until its own are picked, and shows them like any other dates.
  const innerSpan: DateSpan = { from: monthStart(months[from]), to: monthEnd(months[to]) };

  // Share of net sales is a figure for categories and items. One item month by month shows net sales or units.
  const metricOpts = CAT_METRICS.filter((m) => level < 2 || m.value !== "share").map((m) => ({ value: m.value, label: m.label }));
  const categoryOpts = [{ value: "all", label: "All categories" }, ...liveCats.map((c) => ({ value: c, label: c }))];
  const itemOpts = [{ value: "all", label: `All items in ${viewCat}` }, ...catItems.map((r) => ({ value: r.it.name, label: r.it.name, meta: rm(r.net) }))];

  // What is on the same bill as the item picked (or the best seller of the category in view).
  const basketOptions = useMemo(() => (baskets ? Object.entries(baskets.items).sort((x, y) => y[1].b - x[1].b).map(([name, v]) => ({ value: name, label: name, meta: `${units(v.b)} bills` })) : []), [baskets]);
  const pickedItem = baskets && baskets.items[picked] ? picked : (baskets && rankedAll.find((r) => baskets.items[r.it.name])?.it.name) || basketOptions[0]?.value || "";
  const bk = baskets?.items[pickedItem];
  const totalBills = baskets ? baskets.billsByMonth.reduce((s2, v) => s2 + v, 0) : 0;
  const chainItems = baskets && totalBills ? baskets.billsByMonth.reduce((s2, v, i) => s2 + v * baskets.itemsPerBill[i], 0) / totalBills : 0;
  const chainValue = baskets && totalBills ? baskets.billsByMonth.reduce((s2, v, i) => s2 + v * baskets.valuePerBill[i], 0) / totalBills : 0;
  // The partners of the item picked, most bills together first, or most over-represented first (lift: how much more likely than chance).
  const partners = useMemo(() => {
    const list = bk ? bk.p.map(([name, co, lift]) => ({ name, co, attach: bk.b ? co / bk.b : 0, lift })) : [];
    return psort === "lift" ? [...list].sort((x, y) => y.lift - x.lift) : list;
  }, [bk, psort]);
  const pairRow = partners.find((r) => r.name === pair) ?? partners[0];
  // Two lines for a decision: the partner with the strongest real pull (at least 5% of the bills, 1.5× chance or more), and the biggest partner that is only popular.
  const strongest = [...partners].filter((r) => r.attach >= 0.05 && r.lift >= 1.5).sort((x, y) => y.lift - x.lift)[0];
  const popular = [...partners].filter((r) => r.lift < 1.15).sort((x, y) => y.attach - x.attach)[0];

  const reset = () => {
    setSpan(defaultSpan);
    setMeasure("net");
    setQ("");
    setCat("all");
    onChannel("all");
    clearTable();
  };

  return (
    <>
      <FilterBar
        active={[
          ...(!isDefault ? [{ key: "m", label: `Dates: ${rangeLabel}`, onClear: () => setSpan(defaultSpan) }] : []),
          ...(cat !== "all" ? [{ key: "c", label: `Category: ${cat}`, onClear: () => setCat("all") }] : []),
          ...(q ? [{ key: "q", label: `Item: “${q}”`, onClear: () => setQ("") }] : []),
          ...(measure !== "net" ? [{ key: "mea", label: "Rank by: Units", onClear: () => setMeasure("net") }] : []),
          ...(channel !== "all" ? [{ key: "ch", label: `Channel: ${ITEM_CHANNELS.find((c) => c.key === channel)?.label}`, onClear: () => onChannel("all") }] : []),
        ]}
        onClearAll={reset}
        summary={`${base.length} items · ${rangeLabel} (the figures are monthly, so dates count as whole months) · ${outlets} of the 46 HQ outlets`}
      >
        <FilterSearch value={q} onChange={setQ} placeholder="Search items" />
        <ChannelFilter value={channel} onChange={onChannel} loaded={loaded} />
        <DateRangeFilter label="Dates" value={span} onChange={(s) => setSpan(isOpen(s) ? defaultSpan : s)} min={page.min} max={page.max} presets={presets} hideTime />
        <FilterSelect boxed label="Category" value={cat} onChange={setCat} options={[{ value: "all", label: "All categories" }, ...categories.map((c) => ({ value: c, label: c }))]} />
        <FilterSelect boxed label="Rank by" value={measure} onChange={(v) => setMeasure(v as Measure)} options={[{ value: "net", label: "Net sales (RM)" }, { value: "units", label: "Units" }]} />
      </FilterBar>

      <section aria-label="Summary">
        <Kpis
          label="Item sales summary"
          columns={4}
          stacked
          kpis={[
            { key: "net", count: rm(totNet), label: `net sales · RM ${short(totNet / Math.max(1, to - from + 1))} a month`, note: `Net sales of the items shown, ${rangeLabel}. After discount, before SST and service charge. A combo counts at its own price; the pizzas inside it carry RM 0 (see the note under the table).` },
            { key: "units", count: qty(totUnits), label: "sold", note: `Units of the items shown, ${rangeLabel}. Units inside combos and sets are counted here.` },
            { key: "items", count: `${base.length} items`, label: `sold · ${base.filter((r) => r.it.u[to] > 0).length} still selling in ${monthShort(months[to])}`, note: `Items with at least one sale in ${rangeLabel}. "Still selling" means a sale in ${lastLabel}.` },
            { key: "top", count: topItem ? topItem.it.name : "–", label: topItem && totVal ? `top item · ${((val(topItem) / totVal) * 100).toFixed(1)}% of ${measure === "net" ? "net sales" : "units"}` : "top item", note: topItem ? `${topItem.it.name}: ${rm(topItem.net)}, ${units(topItem.u)} units.` : "No item matches the filters." },
          ]}
        />
      </section>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="Ranked items and categories" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-5 lg:border-r lg:border-b-0">
            <div className="min-w-0">
              <h2 className="text-base font-semibold">{showLabel || "Items"}</h2>
              <p className="text-xs text-muted-foreground">
                By {measure === "net" ? "net sales" : "units"}, {rangeLabel}. Click an item to find it in the table.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <FilterSelect boxed label="Category" value={viewCat} onChange={(c) => { setView(c); setDrillItem(null); }} options={liveCats.map((c) => ({ value: c, label: c }))} />
              <FilterSelect boxed label="Show" value={show} onChange={(v) => setShow(v as Show)} options={SHOW} />
            </div>
            <div className={cn(rankedRows.length > 10 && "max-h-[560px] overflow-y-auto pr-1")} tabIndex={rankedRows.length > 10 ? 0 : undefined} role={rankedRows.length > 10 ? "region" : undefined} aria-label={rankedRows.length > 10 ? `${showLabel}, scrollable list` : undefined}>
              <TopItems rows={rankedRows} measure={measure} picked={drillItem ?? ""} onPick={selectItem} max={rankedAll[0] ? val(rankedAll[0]) : 1} />
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-4 p-6 lg:col-span-7">
            <div className="min-w-0">
              <nav aria-label="Chart level" className="flex flex-wrap items-center gap-1 text-sm">
                {level > 0 ? (
                  <Button variant="outline" size="sm" className="mr-1" onClick={up}>
                    <ArrowLeft aria-hidden /> Back
                  </Button>
                ) : null}
                <button type="button" disabled={level === 0} onClick={() => (setDrilled(false), selectItem(""))} className={cn("rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring", level === 0 ? "text-base font-semibold" : "text-muted-foreground hover:text-foreground")}>
                  {level === 0 ? "Category performance" : "All categories"}
                </button>
                {level >= 1 ? (
                  <>
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                    <button type="button" disabled={level === 1} onClick={() => selectItem("")} className={cn("rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring", level === 1 ? "text-base font-semibold" : "text-muted-foreground hover:text-foreground")}>
                      {viewCat}
                    </button>
                  </>
                ) : null}
                {level === 2 ? (
                  <>
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                    <span className="text-base font-semibold">{drillItem}</span>
                  </>
                ) : null}
              </nav>
              <p className="mt-1 text-xs text-muted-foreground">
                {level === 2
                  ? `${drillItem}, month by month, ${rangeLabel}. Columns are ${cm === "units" ? "units" : "net sales"}, the line is RM per unit.`
                  : oneMonth
                    ? `${CAT_METRICS.find((x) => x.value === cm)!.title} in ${monthLong(shownMonths[0])}, biggest first. ${
                        level === 0 ? "Click a bar or a name to open that category." : `The ${itemNames.length - (rest.length ? 1 : 0)} biggest items of ${viewCat}, the rest together. Click an item to open it.`
                      }`
                    : `${CAT_METRICS.find((x) => x.value === cm)!.title} by month, ${rangeLabel}. ${
                        level === 0 ? `${viewCat} is at the bottom of each column. Click a column or a name to open that category.` : `The ${itemNames.length - (rest.length ? 1 : 0)} biggest items of ${viewCat}, the rest together. Click an item to open it.`
                      }`}{" "}
                {level > 0 ? "Press Escape or Back to go up." : ""}
              </p>
            </div>
            <div role="group" aria-label="Chart slicers" className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 p-2">
              <FilterSelect boxed label="Metric" value={level === 2 && cm === "share" ? "net" : cm} onChange={(v) => setCm(v as CatMetric)} options={metricOpts} />
              <FilterSelect boxed label="Category" value={level === 0 ? "all" : viewCat} onChange={(v) => (v === "all" ? (setDrilled(false), selectItem("")) : pickCategory(v))} options={categoryOpts} />
              {level >= 1 ? <FilterSearchSelect label="Item" value={drillItem ?? "all"} onChange={(v) => (v === "all" ? selectItem("") : selectItem(v))} options={itemOpts} searchPlaceholder="Search items" /> : null}
            </div>
            {level === 2 && itemRow ? (
              <>
                <ItemMonths months={shownMonths} net={itemRow.n.slice(from, to + 1)} units={itemRow.u.slice(from, to + 1)} outlets={itemRow.o.slice(from, to + 1)} metric={cm === "units" ? "units" : "net"} />
                <p className="text-xs text-muted-foreground tabular-nums">
                  {rm(sum(itemRow.n, from, to))} net sales · {units(sum(itemRow.u, from, to))} units · RM {sum(itemRow.u, from, to) ? (sum(itemRow.n, from, to) / sum(itemRow.u, from, to)).toFixed(2) : "–"} per unit · sold in up to {Math.max(0, ...itemRow.o.slice(from, to + 1))} outlets in a month.
                </p>
              </>
            ) : level === 1 ? (
              oneMonth ? (
                <CategoryBars month={shownMonths[0]} categories={itemNames} focus={itemNames[0] ?? ""} values={itemValues} metric={cm} onPick={pickItem} noun="item" />
              ) : (
                <CategoryStack months={shownMonths} categories={itemNames} focus={itemNames[0] ?? ""} values={itemValues} metric={cm} onPick={pickItem} noun="item" />
              )
            ) : oneMonth ? (
              <CategoryBars month={shownMonths[0]} categories={liveCats} focus={viewCat} values={chartValues} metric={cm} onPick={pickCategory} colors={CATEGORY_COLORS} />
            ) : (
              <CategoryStack months={shownMonths} categories={liveCats} focus={viewCat} values={chartValues} metric={cm} onPick={pickCategory} colors={CATEGORY_COLORS} />
            )}
            <section aria-label="Category scorecard" className="mt-2 flex flex-col gap-2 border-t pt-4">
              <div>
                <h2 className="text-base font-semibold">Category scorecard</h2>
                <p className="text-xs text-muted-foreground">
                  All the figures for each category, {rangeLabel}. The last column compares net sales in {monthLong(months[to])} with {to > from ? monthLong(months[to - 1]) : "the month before, which is outside these dates"}. Click a row to put the category in view.
                </p>
              </div>
              <div className="overflow-x-auto">
                <Table className="text-[13px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-1.5">Category</TableHead>
                      <TableHead className="px-1.5 text-right">Net sales</TableHead>
                      <TableHead className="px-1.5 text-right">Units</TableHead>
                      <TableHead className="px-1.5 text-right">RM / unit</TableHead>
                      <TableHead className="px-1.5 text-right">Share</TableHead>
                      <TableHead className="px-1.5 text-right">{to > from ? `${monthShort(months[to])} vs ${monthShort(months[to - 1])}` : "Change"}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {scoreRows.map((r) => (
                      <TableRow key={r.c} aria-selected={r.c === viewCat} className={cn("cursor-pointer", r.c === viewCat && "bg-muted/60")} onClick={() => pickCategory(r.c)}>
                        <TableCell className={cn("px-1.5", r.c === viewCat && "shadow-[inset_3px_0_0_var(--primary)]")}>
                          <span className="inline-flex items-center gap-1.5">
                            {level === 0 ? <i aria-hidden className="inline-block size-3 shrink-0 rounded-[3px]" style={{ background: CATEGORY_COLORS[r.c] }} /> : null}
                            <button type="button" onClick={() => pickCategory(r.c)} aria-pressed={r.c === viewCat} className="rounded text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
                              {r.c}
                            </button>
                          </span>
                        </TableCell>
                        <TableCell className="px-1.5 text-right tabular-nums">{rm(r.net)}</TableCell>
                        <TableCell className="px-1.5 text-right tabular-nums">{qty(r.u)}</TableCell>
                        <TableCell className="px-1.5 text-right tabular-nums">{r.u && r.net ? rmu(r.net / r.u) : "–"}</TableCell>
                        <TableCell className="px-1.5 text-right tabular-nums">{(r.share * 100).toFixed(1)}%</TableCell>
                        <TableCell className="px-1.5 text-right">
                          <Change now={r.now} before={r.before} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="text-xs text-muted-foreground">
                Pizza, Sides and Pasta are grouped as the POS files them: Sides also holds solo meals, drinks, desserts and add-ons.
                {" Combos and deals are sold as sets: the ringgit is on the combo line, while the pizzas inside carry RM 0 but still count as units."}
              </p>
            </section>
          </div>
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <section aria-label="Bought together" className="grid lg:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-6 lg:border-r lg:border-b-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold">What customers buy with it</h2>
                <p className="text-xs text-muted-foreground">
                  The items that share a bill with {bk ? pickedItem : "an item"}, as a share of the bills that have it. Counted on bills, for all of {baskets ? `${monthLong(baskets.months[0])} to ${monthLong(baskets.months[baskets.months.length - 1])}` : "the year"}. Click a row to look at that pair; the chart below follows it.
                </p>
              </div>
              {baskets ? <FilterSearchSelect label="Item" value={pickedItem} onChange={selectItem} options={basketOptions} searchPlaceholder="Search items" className="max-w-full overflow-hidden" /> : null}
            </div>
            {!baskets ? (
              <p className="py-8 text-center text-sm text-muted-foreground">There is no bill data yet.</p>
            ) : bk ? (
              <>
                <dl className="grid grid-cols-3 divide-x rounded-lg border text-sm">
                  <div className="p-3">
                    <dt className="text-xs text-muted-foreground">Bills with this item</dt>
                    <dd className="text-lg font-semibold tabular-nums">{units(bk.b)} bills</dd>
                  </div>
                  <div className="p-3">
                    <dt className="text-xs text-muted-foreground">Items on those bills</dt>
                    <dd className="text-lg font-semibold tabular-nums">{bk.i.toFixed(2)} items</dd>
                    <dd className="text-xs text-muted-foreground tabular-nums">{chainItems.toFixed(2)} items on an average bill</dd>
                  </div>
                  <div className="p-3">
                    <dt className="text-xs text-muted-foreground">Net sales a bill</dt>
                    <dd className="text-lg font-semibold tabular-nums">RM {bk.v.toFixed(2)}</dd>
                    <dd className="text-xs text-muted-foreground tabular-nums">RM {chainValue.toFixed(2)} on an average bill</dd>
                  </div>
                </dl>
                <div className="flex flex-wrap items-center gap-2">
                  <FilterSelect boxed label="Sort by" value={psort} onChange={(v) => setPsort(v as PartnerSort)} options={[{ value: "together", label: "Bills together" }, { value: "lift", label: "More likely than chance" }]} />
                </div>
                <PartnerList rows={partners} selected={pairRow?.name ?? ""} onPick={setPair} />
                {pairRow ? (
                  <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
                    <p className="min-w-0 flex-1 basis-60">
                      <b className="font-semibold">{pickedItem}</b> with <b className="font-semibold">{pairRow.name}</b>: {units(pairRow.co)} bills together, {(pairRow.attach * 100).toFixed(1)}% of the {units(bk!.b)} bills with {pickedItem}{baskets ? ` and ${((pairRow.co / baskets.bills) * 100).toFixed(2)}% of all bills` : ""}. That is <Likely l={pairRow.lift} />.
                    </p>
                    <Button variant="ghost" className="h-9 shrink-0 gap-1.5 px-3 text-primary hover:text-primary" onClick={() => selectItem(pairRow.name)} aria-label={`Open ${pairRow.name}`}>
                      Open item <ArrowRight aria-hidden className="size-4" />
                    </Button>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">Not enough bills with this item to say what goes with it.</p>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-6">
            <div>
              <h2 className="text-base font-semibold">How big is a bill</h2>
              <p className="text-xs text-muted-foreground">Items on an average POS bill and its net sales, month by month, for the whole chain. A rising line means customers add more to each order.</p>
            </div>
            {baskets ? <BasketTrend months={baskets.months} itemsPerBill={baskets.itemsPerBill} valuePerBill={baskets.valuePerBill} /> : <p className="py-8 text-center text-sm text-muted-foreground">There is no bill data yet.</p>}
            {baskets ? <p className="text-xs text-muted-foreground tabular-nums">{units(baskets.bills)} bills in the 46 HQ outlets. Items are counted once per bill, sizes apart. Add-ons and combo names are not counted as items, the pizzas inside a combo are.</p> : null}
            {baskets && bk ? (
              <div className="mt-2 flex flex-col gap-3 border-t pt-4">
                <div>
                  <h2 className="text-base font-semibold">Real pairing or just popular?</h2>
                  <p className="text-xs text-muted-foreground">
                    Each dot is an item that shares a bill with {pickedItem}. Across: how many of its bills carry it. Up: how much more often than chance. Top right goes together for a reason and is a candidate for a combo or a prompt at the till; bottom right is a best seller that would be on the bill anyway. Click a dot or a row to pick it.
                  </p>
                </div>
                <PartnerScatter rows={partners} item={pickedItem} selected={pairRow?.name ?? ""} onPick={setPair} />
                {strongest || popular ? (
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {strongest ? (
                      <li>
                        <b className="font-semibold">Best pairing:</b> {strongest.name}, on <b className="font-semibold">{(strongest.attach * 100).toFixed(1)}%</b> of these bills and <b className="font-semibold">{strongest.lift.toFixed(1)}×</b> more likely than chance. Worth a combo or a prompt.
                      </li>
                    ) : null}
                    {popular ? (
                      <li>
                        <b className="font-semibold">Popular, not paired:</b> {popular.name} is on <b className="font-semibold">{(popular.attach * 100).toFixed(1)}%</b> of these bills but only <b className="font-semibold">{popular.lift.toFixed(1)}×</b> chance, so it sells well on its own and a combo with {pickedItem} adds little.
                      </li>
                    ) : null}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>
      </Card>

      <Card className="gap-0 p-0 shadow-sm">
        <div className="px-4 pt-4">
          <h2 className="text-base font-semibold">All items</h2>
          <p className="text-xs text-muted-foreground">Ten items a page. The month columns follow Rank by above. A darker cell is a bigger month for that item.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
          <FilterSearch value={tq} onChange={setTq} placeholder="Search this table" />
          <DateRangeFilter label="Dates" value={isOpen(tspan) ? innerSpan : tspan} onChange={(s) => setTspan(isOpen(s) || (s.from === innerSpan.from && s.to === innerSpan.to) ? NO_SPAN : s)} min={inner.min} max={inner.max} presets={tablePresets} hideTime />
          <FilterSelect boxed label="Status" value={status} onChange={(v) => setStatus(v as Status)} options={[{ value: "all", label: "Any" }, { value: "selling", label: `Sold in ${monthShort(months[tTo])}` }, { value: "stopped", label: `Not sold in ${monthShort(months[tTo])}` }]} />
          {sizes.length ? <FilterSelect boxed label="Size" value={size} onChange={setSize} options={[{ value: "all", label: "Any size" }, ...sizes.map((s) => ({ value: s, label: s }))]} /> : null}
        </div>
        {tNarrowed ? (
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
            {tq ? <Chip label={`Search: “${tq}”`} onClear={() => setTq("")} /> : null}
            {tDates ? <Chip label={`Dates: ${tLabel}`} onClear={() => setTspan(NO_SPAN)} /> : null}
            {status !== "all" ? <Chip label={`Status: ${status === "selling" ? `Sold in ${monthShort(months[tTo])}` : `Not sold in ${monthShort(months[tTo])}`}`} onClear={() => setStatus("all")} /> : null}
            {size !== "all" ? <Chip label={`Size: ${size}`} onClear={() => setSize("all")} /> : null}
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearTable}>
              Clear all
            </Button>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t px-4 py-3">
          <p aria-live="polite" className="text-sm">
            <b className="text-base font-semibold tabular-nums">
              {tableRows.length} {tableRows.length === 1 ? "item" : "items"}
            </b>
            <span className="text-muted-foreground tabular-nums">
              {" "}
              · {rm(tableNet)} · {units(tableUnits)} units · {tLabel}
            </span>
            {q ? <span className="text-muted-foreground"> · matching “{q.trim()}”</span> : null}
            {tq ? <span className="text-muted-foreground"> · in this table matching “{tq.trim()}”</span> : null}
          </p>
          {tNarrowed ? (
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearTable}>
              Clear filters
            </Button>
          ) : null}
        </div>
        <div className="overflow-x-auto px-2 pb-2">
          <Table className="min-w-[1500px]">
            <TableHeader>
              <TableRow>
                <SortHead label="Item" sortKey="name" sort={tv.sort} onSort={tv.toggleSort} className="sticky left-0 z-10 min-w-64 bg-card text-left" />
                <SortHead label="Category" sortKey="category" sort={tv.sort} onSort={tv.toggleSort} className="text-left" />
                <SortHead label="Net sales" sortKey="net" sort={tv.sort} onSort={tv.toggleSort} className={cn("text-right", measure === "net" && "text-primary")} />
                <SortHead label="Units" sortKey="units" sort={tv.sort} onSort={tv.toggleSort} className={cn("text-right", measure === "units" && "text-primary")} />
                <SortHead label="RM per unit" sortKey="avg" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                <SortHead label="Share" sortKey="share" sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                {tMonths.map((m, i) => (
                  <SortHead key={m} label={monthTicksOf(tMonths)[i]} sortKey={`m${tFrom + i}`} sort={tv.sort} onSort={tv.toggleSort} className="text-right" />
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow className="bg-muted/50 font-semibold hover:bg-muted/50">
                <TableCell className="sticky left-0 bg-muted pl-3">All {tableRows.length} items</TableCell>
                <TableCell />
                <TableCell className="text-right tabular-nums">{rm(tableNet)}</TableCell>
                <TableCell className="text-right tabular-nums">{qty(tableUnits)}</TableCell>
                <TableCell className="text-right tabular-nums">{tableUnits ? rmu(tableNet / tableUnits) : "–"}</TableCell>
                <TableCell className="text-right tabular-nums">{tableAllNet ? `${((tableNet / tableAllNet) * 100).toFixed(1)}%` : "–"}</TableCell>
                {tMonths.map((m, i) => {
                  const v = tableRows.reduce((s, r) => s + ((measure === "net" ? r.it.n[tFrom + i] : r.it.u[tFrom + i]) ?? 0), 0);
                  return (
                    <TableCell key={m} className="text-right tabular-nums">
                      {measure === "net" ? rmShort(v) : qty(v)}
                    </TableCell>
                  );
                })}
              </TableRow>
              {tv.rows.map((r) => (
                <TableRow key={r.it.sku + r.it.name}>
                  <TableCell className="sticky left-0 z-[1] max-w-72 bg-card pl-3">
                    <div className="flex items-baseline gap-2">
                      <span className="w-6 shrink-0 text-xs text-muted-foreground tabular-nums">{rank.get(r.it.sku + r.it.name)}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium" title={r.it.name}>
                          {r.it.name}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {r.it.sku}
                          {r.it.sub && r.it.sub !== r.it.category ? ` · ${r.it.sub}` : ""}
                        </span>
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{r.it.category}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", measure === "net" && "font-semibold")}>{rm(r.net)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", measure === "units" && "font-semibold")}>{qty(r.u)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.u && r.net ? rmu(r.net / r.u) : "–"}</TableCell>
                  <TableCell className="text-right tabular-nums">{tableAllNet ? `${((r.net / tableAllNet) * 100).toFixed(1)}%` : "–"}</TableCell>
                  {tMonths.map((m, i) => {
                    const v = (measure === "net" ? r.it.n[tFrom + i] : r.it.u[tFrom + i]) ?? 0;
                    return (
                      <TableCell key={m} className={cn("text-right tabular-nums", !v && "text-muted-foreground")} style={{ background: v ? `color-mix(in oklab, var(--primary) ${Math.round((v / rowMax(r.it)) * 14)}%, transparent)` : undefined }}>
                        {v ? (measure === "net" ? rm(v) : qty(v)) : "–"}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {!tableRows.length ? (
            <div className="px-4 py-12 text-center">
              <p className="font-semibold">No items match these filters</p>
              <Button variant="outline" className="mt-4" onClick={clearTable}>
                Clear filters
              </Button>
            </div>
          ) : null}
        </div>
        <TablePagination view={tv} noun="items" note="Combos and deals are a category of their own. A pizza sold inside a combo adds to the units but little or nothing to the ringgit, so RM per unit is only a guide for items sold on their own. The figures are monthly, so dates count as whole months." />
      </Card>

      <HowToRead first={months[0]} last={months[months.length - 1]} />
    </>
  );
}
