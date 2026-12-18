"use client";

import { SHOW_SAMPLE } from "@/lib/flags";
import { OtherNamesNote } from "@/components/other-names-note";
import { Upload as UploadIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { ChannelLogo } from "@/components/channel-parts";
import { useData } from "@/components/data-provider";
import { ItemSalesUploadCard } from "@/components/item-sales-upload";
import { DateRangeFilter } from "@/components/date-range-filter";
import { FilterSelect } from "@/components/filter-select";
import type { SelectOption } from "@/components/filter-select";
import { CheckStatus } from "@/components/item-status";
import { PageHeader } from "@/components/page-header";
import { FilterBar, FilterSearch } from "@/components/sales-ui";
import { SourceLogo } from "@/components/source-logo";
import { SortHead, TablePagination } from "@/components/table-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableView } from "@/hooks/use-table-view";
import { dKey, fmtD, hasMv, nGrns, nItems, outletsOf, toIsoDate } from "@/lib/calc";
import { fetchItemDays, itemDbOn, type ItemDay } from "@/lib/item-sales-db";
import { Tip } from "@/components/tip";
import { confirmDialog } from "@/lib/notify";
import { CHANNELS } from "@/lib/channel-mock";
import type { ChannelKey } from "@/lib/channel-mock";
import { NO_COLUMN_FILTERS, NO_UPLOADER, distinct, matchesColumns, matchesSearch, type ColumnFilters, type Tri, type UploadRow } from "@/lib/upload-filter";
import { NO_SPAN, datePresets, dowText, fromIso, inFilter, inSpan, isOpen, spanText, toIso, todaySpan, type DateSpan, type Dow } from "@/lib/date-span";
import { FULL_DAY, hourIn, isFullDay, timeText, type TimeRange } from "@/lib/time-range";
import { todayIso } from "@/lib/today";
import type { DatePreset } from "@/components/date-range-filter";
import type { Day, Kind } from "@/lib/types";
import { cn } from "@/lib/utils";

// Where each file comes from. The page detects the type of every file by itself, so a card is only a place to drop files
// and a count of what is loaded. The logo says which system the file is exported from.
type Logo = { type: "img"; src: string; name: string } | { type: "channels" } | { type: "channel"; key: ChannelKey };
// `id` is only set where several cards share one kind (the four platforms all take "Sales by channel" files): it keeps their keys and drop highlights apart.
const SOURCES: { kind: Kind; id?: string; title: string; hint: string; accept: string; required: boolean; logo: Logo; loaded: (d: Day) => boolean }[] = [
  { kind: "sales", title: "POS sales", hint: "Product Sales Listing, .xlsx", accept: ".xlsx,.xls", required: true, logo: { type: "img", src: "/logos/zeoniq.png", name: "Zeoniq" }, loaded: (d) => !!d.sales },
  { kind: "stockcount", title: "Stock count", hint: "Stock Count Raw Materials, AM and PM, .xlsx", accept: ".xlsx,.xls", required: true, logo: { type: "img", src: "/logos/codemax.png", name: "Codemax" }, loaded: (d) => !!d.nCounts },
  { kind: "movement", title: "Stock movement", hint: "Movement Details Raw Materials, .xlsx", accept: ".xlsx,.xls", required: true, logo: { type: "img", src: "/logos/codemax.png", name: "Codemax" }, loaded: (d) => hasMv(d) },
  { kind: "grn", title: "GRN, goods received", hint: "Goods Received Note, .pdf", accept: ".pdf", required: false, logo: { type: "img", src: "/logos/codemax.png", name: "Codemax" }, loaded: (d) => nGrns(d) > 0 },
  // One card for each platform. The page still detects the platform from the file itself, so a file dropped on the wrong card is read as what it is.
  { kind: "channels", id: "channels-app", title: "App sales", hint: "Order export of the US Pizza App, .xlsx or .csv", accept: ".csv,.xlsx,.xls", required: false, logo: { type: "channel", key: "app" }, loaded: (d) => channelsOf(d).includes("app") },
  { kind: "channels", id: "channels-grab", title: "GrabFood sales", hint: "GrabFood order export, .xlsx or .csv", accept: ".csv,.xlsx,.xls", required: false, logo: { type: "channel", key: "grab" }, loaded: (d) => channelsOf(d).includes("grab") },
  { kind: "channels", id: "channels-shopee", title: "ShopeeFood sales", hint: "ShopeeFood order export, .xlsx or .csv", accept: ".csv,.xlsx,.xls", required: false, logo: { type: "channel", key: "shopee" }, loaded: (d) => channelsOf(d).includes("shopee") },
  { kind: "channels", id: "channels-panda", title: "foodpanda sales", hint: "foodpanda financial statement or order history, .xlsx or .csv", accept: ".csv,.xlsx,.xls", required: false, logo: { type: "channel", key: "panda" }, loaded: (d) => channelsOf(d).includes("panda") },
  { kind: "checklist", title: "Checklists", hint: "Checklist Reports, .xlsx", accept: ".xlsx,.xls", required: false, logo: { type: "img", src: "/logos/treeams.png", name: "TreeAMS" }, loaded: () => false },
];
// The cards are grouped by the system the files come from, so a person finds the right place by its label. The order is the order on the page.
// Each group is a panel whose heading carries the logo of its system (the channels show all four), so a person tells the sections apart by
// the logo before reading a word. The logo is the only colour a panel has.
const GROUPS: { id: string; title: string; hint: string; kinds: Kind[]; logo: Logo }[] = [
  { id: "codemax", title: "Codemax", hint: "Stock and deliveries: stock count, stock movement and goods received notes.", kinds: ["stockcount", "movement", "grn"], logo: { type: "img", src: "/logos/codemax.png", name: "Codemax" } },
  { id: "pos", title: "POS (Zeoniq)", hint: "What the till sold each day, and what each item sold.", kinds: ["sales"], logo: { type: "img", src: "/logos/zeoniq.png", name: "Zeoniq" } },
  { id: "channels", title: "Other channels", hint: "Sales and items of the US Pizza App, GrabFood, ShopeeFood and foodpanda.", kinds: ["channels"], logo: { type: "channels" } },
  { id: "treeams", title: "TreeAMS", hint: "Checklist reports.", kinds: ["checklist"], logo: { type: "img", src: "/logos/treeams.png", name: "TreeAMS" } },
];

// The item cards of the delivery platforms, under the Items divider of Other channels (the POS item parser is live and sits with the POS).
// This is the layout only: these cards take no files yet, and each one says so. When a parser is built, its card gets a Kind like the cards in SOURCES.
type ItemLogo = { type: "img"; src: string; name: string } | { type: "channel"; key: ChannelKey };
const ITEM_SOURCES: { id: string; title: string; hint: string; logo: ItemLogo }[] = [
  { id: "app", title: "US Pizza App items", hint: "Item export of the App, format to be confirmed", logo: { type: "channel", key: "app" } },
  { id: "grab", title: "GrabFood items", hint: "Item export of GrabFood, format to be confirmed", logo: { type: "channel", key: "grab" } },
  { id: "shopee", title: "ShopeeFood items", hint: "Item export of ShopeeFood, format to be confirmed", logo: { type: "channel", key: "shopee" } },
  { id: "panda", title: "foodpanda items", hint: "Item export of foodpanda, format to be confirmed", logo: { type: "channel", key: "panda" } },
];
const CHANNEL_LOGOS = CHANNELS.filter((c) => c.key !== "walkin");
const CHANNEL_BY_KEY = Object.fromEntries(CHANNELS.map((c) => [c.key, c])) as Record<ChannelKey, (typeof CHANNELS)[number]>;
type ChannelFilter = "all" | "none" | ChannelKey;
const SHOW_LABEL: Record<string, string> = { all: "All records", missing: "Something missing", ok: "Complete" };

const fmtTs = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(+d) ? "" : d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

// The delivery channels a day has figures for, in a fixed order: the App, then Grab, Shopee and FoodPanda. The platform files fill
// day.platforms (Apps is the US Pizza App). The older single figure per channel in day.channels counts too.
// The dropdowns have no empty choice, so "any" is this word and the filter itself keeps "".
const ANY = "__any__";
const CH_ORDER: ChannelKey[] = ["app", "grab", "shopee", "panda"];
const PLATFORM_CH = { grab: "grab", shopee: "shopee", apps: "app", panda: "panda" } as const;
function channelsOf(d: Day): ChannelKey[] {
  const has = new Set<ChannelKey>();
  for (const [k, v] of Object.entries(d.platforms ?? {})) if (v && k in PLATFORM_CH) has.add(PLATFORM_CH[k as keyof typeof PLATFORM_CH]);
  for (const k of ["grab", "shopee", "panda", "app"] as const) if (d.channels?.[k]) has.add(k);
  return CH_ORDER.filter((k) => has.has(k));
}

// The local day and hour a day was uploaded, for the "Uploaded" filter. A day with no upload time has none (hour -1).
function upParts(iso?: string): { upDay: string; upHour: number } {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(+d) ? { upDay: toIso(d), upHour: d.getHours() } : { upDay: "", upHour: -1 };
}

type DayRow = UploadRow & { key: string; outlet: string; date: string; iso: string; sample: boolean; sales: boolean; channels: boolean; chs: ChannelKey[]; count: boolean; movement: boolean; grn: boolean; complete: boolean; items: number; itemSales: "saved" | "read" | ""; itemBills: number; itemNet: number; itemKinds: number; by: string; at: string; files: string[]; upDay: string; upHour: number };

function SourceCard({ source, loadedText, names, over, setOver, onFiles, disabled }: { source: (typeof SOURCES)[number]; loadedText: string; names: string[]; over: boolean; setOver: (on: boolean) => void; onFiles: (files: File[]) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const has = names.length > 0;
  return (
    <div
      className={cn("flex flex-col gap-3 rounded-xl border-2 border-dashed bg-card p-5 shadow-sm transition-colors", has && "border-solid border-success/60", over && "border-solid border-primary bg-primary/5")}
      aria-busy={disabled}
      onDragEnter={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = [...e.dataTransfer.files];
        if (f.length && !disabled) onFiles(f);
      }}
    >
      <div className="flex min-h-8 items-start justify-between gap-3">
        {source.logo.type === "img" ? (
          <SourceLogo src={source.logo.src} name={source.logo.name} />
        ) : source.logo.type === "channel" ? (
          <ChannelLogo channel={CHANNEL_BY_KEY[source.logo.key]} size="chip" />
        ) : (
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {CHANNEL_LOGOS.map((c) => (
              <ChannelLogo key={c.key} channel={c} size="chip" />
            ))}
          </span>
        )}
        <span className="shrink-0 text-xs text-muted-foreground">{source.required ? "Required" : "Optional"}</span>
      </div>
      <div>
        <h3 className="text-sm font-semibold">{source.title}</h3>
        <p className="text-xs text-muted-foreground">{source.hint}</p>
      </div>
      <p className="text-xs tabular-nums">
        <span className="text-muted-foreground">{loadedText}</span>
      </p>
      {has ? (
        <ul aria-label={`Added this visit to ${source.title}`} className="text-xs font-medium break-all text-success">
          {names.slice(0, 2).map((n) => (
            <li key={n}>&#10003; {n}</li>
          ))}
          {names.length > 2 ? <li className="font-normal text-muted-foreground">and {names.length - 2} more</li> : null}
        </ul>
      ) : null}
      <input
        ref={input}
        type="file"
        multiple
        accept={source.accept}
        className="hidden"
        aria-label={`Choose files for ${source.title}`}
        onChange={(e) => {
          const f = [...(e.target.files || [])];
          if (f.length) onFiles(f);
          e.target.value = "";
        }}
      />
      <Button variant="outline" className="mt-auto self-start" disabled={disabled} onClick={() => input.current?.click()}>
        <UploadIcon aria-hidden /> Upload files
      </Button>
    </div>
  );
}

// One group of cards: a panel with a heading strip. The strip carries the system's logo large on the left, the title and a line under it,
// and a count on the right. `cols` is 4 for the group that lines the four platforms up in columns (Sales above Items).
function GroupPanel({ id, title, hint, mark, chip, cols = 3, children }: { id: string; title: string; hint: string; mark: React.ReactNode; chip: string; cols?: 3 | 4; children: React.ReactNode }) {
  return (
    <div role="group" aria-labelledby={`up-${id}`} className="overflow-hidden rounded-2xl border bg-card/50 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b bg-muted/60 px-5 py-3">
        <div className="flex min-h-11 max-w-full min-w-28 items-center gap-2">{mark}</div>
        <div className="min-w-0 flex-1 basis-60">
          <h2 id={`up-${id}`} className="text-lg leading-tight font-semibold">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
        <span className="shrink-0 rounded-full border bg-background px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">{chip}</span>
      </div>
      <div className={cn("grid gap-4 p-5 sm:grid-cols-2", cols === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>{children}</div>
    </div>
  );
}

// A label with a line after it, across the whole grid of a panel, to split it into parts (Sales, Items).
function GroupDivider({ label }: { label: string }) {
  return (
    <div role="presentation" className="col-span-full flex items-center gap-3 not-first:mt-2">
      <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  );
}

// A card for an item parser that is not built yet: same look as SourceCard, but it takes no files and says so.
function ItemSourceCard({ source }: { source: (typeof ITEM_SOURCES)[number] }) {
  const channel = source.logo.type === "channel" ? CHANNEL_BY_KEY[source.logo.key] : null;
  return (
    <div className="flex flex-col gap-3 rounded-xl border-2 border-dashed bg-card p-5 shadow-sm">
      <div className="flex min-h-8 items-start justify-between gap-3">
        {source.logo.type === "img" ? <SourceLogo src={source.logo.src} name={source.logo.name} /> : channel ? <ChannelLogo channel={channel} size="chip" /> : null}
        <span className="shrink-0 text-xs text-muted-foreground">Optional</span>
      </div>
      <div>
        <h3 className="text-sm font-semibold">{source.title}</h3>
        <p className="text-xs text-muted-foreground">{source.hint}</p>
      </div>
      <p className="text-xs text-muted-foreground">Parser not built yet. This card takes no files.</p>
      <Button variant="outline" className="mt-auto self-start" disabled>
        <UploadIcon aria-hidden /> Upload files
      </Button>
    </div>
  );
}

export default function Upload() {
  const { store, checklist, fileNames, handleFiles, loadSample, clearAll, status, progress, requests, deleteDay, requestDelete, bounds, hidden } = useData();
  const { isAdmin } = useAuth();
  const [over, setOver] = useState<string | null>(null); // the card a file is being dragged over: its id, or its kind
  const [q, setQ] = useState("");
  const [show, setShow] = useState("all");
  const [span, setSpan] = useState<DateSpan>(todaySpan);
  const [dow, setDow] = useState<Dow>("all");
  const [upSpan, setUpSpan] = useState<DateSpan>(NO_SPAN); // the day files were uploaded
  const [upHours, setUpHours] = useState<TimeRange>(FULL_DAY); // and the hour of that day
  const [ch, setCh] = useState<ChannelFilter>("all");
  const [cols, setCols] = useState<ColumnFilters>(NO_COLUMN_FILTERS); // one filter for each column of the table
  const setCol = <K extends keyof ColumnFilters>(k: K, v: ColumnFilters[K]) => setCols((c) => ({ ...c, [k]: v }));
  // The outlet-days that have item sales ("OUTLETKEY|yyyy-mm-dd"): saved in Supabase, or only read this visit when Supabase is not connected.
  const [itemSaved, setItemSaved] = useState<Map<string, ItemDay>>(new Map());
  const [itemRead, setItemRead] = useState<Set<string>>(new Set());
  const loadItemDays = () => {
    if (itemDbOn) void fetchItemDays().then((d) => setItemSaved(new Map(d.filter((x) => x.platform === "pos").map((x) => [x.id, x]))));
  };
  useEffect(loadItemDays, []);

  const days = useMemo(() => Object.values(store), [store]);
  const nD = days.length;
  const nO = Object.keys(outletsOf(store)).length;
  const pending = useMemo(() => new Set(requests.map((r) => r.dataset_id)), [requests]);

  // One row for every saved outlet and day, newest first.
  const rows: DayRow[] = useMemo(
    () =>
      Object.keys(store)
        .map((key) => {
          const d = store[key];
          const chs = channelsOf(d);
          const [sales, channels, count, movement, grn] = [!!d.sales, chs.length > 0, !!d.nCounts, hasMv(d), nGrns(d) > 0];
          return { key, outlet: d.outlet, date: d.date, dateText: fmtD(d.date), iso: toIsoDate(d.date), sample: d.sample, sales, channels, chs, chLabels: chs.map((k) => CHANNEL_BY_KEY[k].label), count, movement, grn, complete: sales && count && movement, items: nItems(d), itemSales: (itemSaved.has(`${key.split("|")[0]}|${toIsoDate(d.date)}`) ? "saved" : itemRead.has(`${key.split("|")[0]}|${toIsoDate(d.date)}`) ? "read" : "") as DayRow["itemSales"], itemBills: itemSaved.get(`${key.split("|")[0]}|${toIsoDate(d.date)}`)?.bills ?? 0, itemNet: itemSaved.get(`${key.split("|")[0]}|${toIsoDate(d.date)}`)?.net ?? 0, itemKinds: itemSaved.get(`${key.split("|")[0]}|${toIsoDate(d.date)}`)?.items ?? 0, by: d.upBy ?? "", at: d.upAt ?? "", atText: fmtTs(d.upAt), files: d.files ?? [], ...upParts(d.upAt) };
        })
        .sort((a, b) => dKey(b.date) - dKey(a.date) || a.outlet.localeCompare(b.outlet)),
    [store, itemSaved, itemRead],
  );

  const hasChannel = (r: DayRow, c: ChannelFilter) => (c === "all" ? true : c === "none" ? r.chs.length === 0 : r.chs.includes(c));
  // A day with no upload time cannot match once an uploaded day or hour is chosen.
  const upOn = !isOpen(upSpan) || !isFullDay(upHours);
  const uploadedIn = (r: DayRow) => !upOn || (r.upDay !== "" && inSpan(r.upDay, upSpan) && hourIn(r.upHour, upHours));
  const filtered = rows.filter((r) => (show === "all" || (show === "ok" ? r.complete : !r.complete)) && hasChannel(r, ch) && inFilter(r.iso, span, dow) && uploadedIn(r) && matchesColumns(r, cols) && matchesSearch(r, q));
  // The channel dropdown: each platform with its logo and how many days have it, then the days with none.
  const channelOptions: SelectOption<ChannelFilter>[] = [
    { value: "all", label: "All channels", meta: String(rows.length) },
    ...CH_ORDER.map((k) => ({ value: k, label: CHANNEL_BY_KEY[k].label, icon: <ChannelLogo channel={CHANNEL_BY_KEY[k]} size="chip" showName={false} />, meta: String(rows.filter((r) => hasChannel(r, k)).length) })),
    { value: "none", label: "No channel", meta: String(rows.filter((r) => hasChannel(r, "none")).length) },
  ];
  const channelLabel = (c: ChannelFilter) => channelOptions.find((o) => o.value === c)!.label;
  const missing = rows.filter((r) => !r.complete).length;
  // The row count is one row for each outlet on each day. What the person means by "days" is the calendar days, so both are said.
  const shownDays = new Set(filtered.map((r) => r.iso)).size;
  const shownOutlets = new Set(filtered.map((r) => r.outlet)).size;
  const shownMissing = filtered.filter((r) => !r.complete).length;
  // Options for the column filters, with how many days each one holds.
  const outletOptions: SelectOption<string>[] = [{ value: ANY, label: "All outlets", meta: String(rows.length) }, ...distinct(rows, (r) => r.outlet).map((o) => ({ value: o.value, label: o.value, meta: String(o.count) }))];
  const noUploader = rows.filter((r) => r.by === "").length;
  const byOptions: SelectOption<string>[] = [
    { value: ANY, label: "Anyone", meta: String(rows.length) },
    ...distinct(rows, (r) => r.by).map((o) => ({ value: o.value, label: o.value, meta: String(o.count) })),
    ...(noUploader ? [{ value: NO_UPLOADER, label: "Not recorded", meta: String(noUploader) }] : []),
  ];
  // A GRN is a delivery record and is optional, so for that column "not loaded" is "None", not "Missing".
  const triOptions = (pick: (r: DayRow) => boolean, none = "Missing"): SelectOption<Tri>[] => [
    { value: "all", label: "All", meta: String(rows.length) },
    { value: "yes", label: "Loaded", meta: String(rows.filter(pick).length) },
    { value: "no", label: none, meta: String(rows.filter((r) => !pick(r)).length) },
  ];
  const TRI_COLUMNS: { key: "sales" | "count" | "movement" | "grn"; label: string; pick: (r: DayRow) => boolean }[] = [
    { key: "sales", label: "POS sales", pick: (r) => r.sales },
    { key: "count", label: "Stock count", pick: (r) => r.count },
    { key: "movement", label: "Movement", pick: (r) => r.movement },
    { key: "grn", label: "GRN", pick: (r) => r.grn },
  ];
  const triWord = (t: Tri, key: string) => (t === "yes" ? "loaded" : key === "grn" ? "none" : "missing");
  const view = useTableView(filtered, {
    pageSize: 10,
    resetKey: `${q}|${show}|${ch}|${span.from}|${span.to}|${dow}|${upSpan.from}|${upSpan.to}|${upHours.from}|${upHours.to}|${JSON.stringify(cols)}`,
    sorts: { date: (r) => dKey(r.date), outlet: (r) => r.outlet, sales: (r) => Number(r.sales), channels: (r) => r.chs.length, count: (r) => Number(r.count), movement: (r) => Number(r.movement), grn: (r) => Number(r.grn), itemSales: (r) => (r.itemSales === "saved" ? 1 + r.itemBills : 0), items: (r) => r.items, at: (r) => r.at },
  });
  const isos = rows.map((r) => r.iso).filter(Boolean).sort();
  const min = bounds ? fromIso(bounds.min) : isos.length ? fromIso(isos[0]) : new Date(2026, 0, 1);
  const max = fromIso(todayIso()); // the calendar runs up to today, even before today's files are uploaded
  const presets: DatePreset[] = datePresets();
  // The days anything was uploaded, shaded on the "Uploaded" calendar so a person can pick a day and see who uploaded then.
  const upDays = useMemo(() => new Set(rows.map((r) => r.upDay).filter(Boolean)), [rows]);
  const upMin = upDays.size ? fromIso([...upDays].sort()[0]) : min;
  const colsOn = JSON.stringify(cols) !== JSON.stringify(NO_COLUMN_FILTERS);
  const narrowed = q !== "" || show !== "all" || ch !== "all" || !isOpen(span) || dow !== "all" || upOn || colsOn;
  const clearFilters = () => {
    setQ("");
    setShow("all");
    setCh("all");
    setSpan(NO_SPAN);
    setDow("all");
    setUpSpan(NO_SPAN);
    setUpHours(FULL_DAY);
    setCols(NO_COLUMN_FILTERS);
  };

  // What is loaded for each source, worked out from the saved days.
  const loaded = (s: (typeof SOURCES)[number]) => {
    if (s.kind === "checklist") {
      const n = Object.keys(checklist).length;
      return n ? `${n} ${n === 1 ? "outlet" : "outlets"} loaded` : "Nothing loaded yet";
    }
    const mine = days.filter(s.loaded);
    if (!mine.length) return "Nothing loaded yet";
    const last = mine.map((d) => d.date).sort((a, b) => dKey(b) - dKey(a))[0];
    const nDays = new Set(mine.map((d) => d.date)).size;
    return `${mine.length} outlet ${mine.length === 1 ? "day" : "days"} (${nDays} calendar ${nDays === 1 ? "day" : "days"}) loaded · latest ${fmtD(last)}`;
  };
  const clear = async () => {
    const yes = await confirmDialog({ title: "Clear all data?", text: "This removes every loaded day, including the saved copy in Supabase, for everyone. It cannot be undone.", confirmText: "Clear all data", danger: true });
    if (yes) await clearAll();
  };

  return (
    <>
      <PageHeader title="Upload data" subtitle="Drop the files of one outlet and day. The page detects each file type, joins them and works out the variance." />
      <div role="status" aria-live="polite" className="min-h-5 text-sm text-muted-foreground">
        {status || (nD ? `${nO} ${nO === 1 ? "outlet" : "outlets"}, ${nD} outlet ${nD === 1 ? "day" : "days"} loaded. Parsed in your browser and saved to your cloud.` : "Nothing loaded yet. Everything is parsed in your browser and saved to your cloud. No file leaves your machine.")}
      </div>

      <OtherNamesNote names={hidden} />

      <section aria-label="Upload files" className="flex flex-col gap-6">
        {GROUPS.map((g) => {
          const cards = SOURCES.filter((s) => g.kinds.includes(s.kind));
          const mark = g.logo.type === "img" ? (
            <SourceLogo big src={g.logo.src} name={g.logo.name} />
          ) : (
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {CHANNEL_LOGOS.map((c) => (
                <ChannelLogo key={c.key} channel={c} size="kpi" />
              ))}
            </span>
          );
          // The POS item parser is live and sits with the POS; the platforms' item cards sit under the Items divider of Other channels.
          const withPosItems = g.id === "pos";
          const withPlatformItems = g.id === "channels";
          const total = cards.length + (withPosItems ? 1 : 0) + (withPlatformItems ? ITEM_SOURCES.length : 0);
          return (
            <GroupPanel key={g.id} id={g.id} title={g.title} hint={g.hint} mark={mark} chip={`${total} ${total === 1 ? "file type" : "file types"}`} cols={withPlatformItems ? 4 : 3}>
              {withPlatformItems ? <GroupDivider label="Sales" /> : null}
              {cards.map((s) => {
                const cardId = s.id ?? s.kind;
                // The four platform cards share one kind, so the files added this visit are told by the page's status line and toast, not listed on each card.
                return <SourceCard key={cardId} source={s} loadedText={loaded(s)} names={s.logo.type === "channel" ? [] : fileNames[s.kind]} over={over === cardId} setOver={(on) => setOver(on ? cardId : null)} onFiles={(f) => void handleFiles(f)} disabled={!!progress} />;
              })}
              {withPosItems ? (
                <ItemSalesUploadCard
                  title="POS items"
                  hint="Sales Details Report (one line for each item on a bill), .xlsx"
                  logo={{ src: "/logos/zeoniq.png", name: "Zeoniq" }}
                  onDays={(ids, saved) => (saved ? loadItemDays() : setItemRead((cur) => new Set([...cur, ...ids])))}
                />
              ) : null}
              {withPlatformItems ? (
                <>
                  <GroupDivider label="Items" />
                  {ITEM_SOURCES.map((s) => (
                    <ItemSourceCard key={s.id} source={s} />
                  ))}
                </>
              ) : null}
            </GroupPanel>
          );
        })}
        <p className="text-xs text-muted-foreground">The three required files for the same outlet and date make a day complete: POS sales, stock count and stock movement. A GRN is a delivery record, so it is optional, and a day without one is a day with no delivery. Sales by channel and checklists are optional too. Upload a week of files to build the history. You can also drop files on a card.</p>
        <div className="flex flex-wrap gap-2">
          {SHOW_SAMPLE ? (
            <Button variant="outline" onClick={loadSample}>
              Load sample day (Ampang)
            </Button>
          ) : null}
          {isAdmin ? (
            <Button variant="outline" onClick={clear}>
              Clear all data
            </Button>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="saved-days" className="flex flex-col gap-3">
        <div>
          <h2 id="saved-days" className="text-base font-semibold">
            Data for each day
          </h2>
          <p className="text-sm text-muted-foreground">{isAdmin ? "As an admin you can delete a day directly." : "Staff can request a delete. An admin approves before anything is removed."}</p>
        </div>

        <FilterBar
          more={
            <>
          <FilterSelect boxed label="Uploaded by" value={cols.by || ANY} onChange={(v) => setCol("by", v === ANY ? "" : v)} options={byOptions} />
          {TRI_COLUMNS.map((c) => (
            <FilterSelect key={c.key} boxed label={c.label} value={cols[c.key]} onChange={(v) => setCol(c.key, v)} options={triOptions(c.pick, c.key === "grn" ? "None" : "Missing")} />
          ))}
          <FilterSelect boxed label="Channel" value={ch} onChange={setCh} options={channelOptions} />
            </>
          }
          moreActive={(cols.by ? 1 : 0) + TRI_COLUMNS.filter((c) => cols[c.key] !== "all").length + (ch !== "all" ? 1 : 0)}
          active={[
            ...(show !== "all" ? [{ key: "show", label: `Show: ${SHOW_LABEL[show]}`, onClear: () => setShow("all") }] : []),
            ...(ch !== "all" ? [{ key: "ch", label: `Channel: ${channelLabel(ch)}`, node: ch === "none" ? undefined : <span className="inline-flex items-center gap-1.5">Channel: <ChannelLogo channel={CHANNEL_BY_KEY[ch]} size="chip" showName={false} /> {channelLabel(ch)}</span>, onClear: () => setCh("all") }] : []),
            ...(!isOpen(span) ? [{ key: "span", label: `Dates: ${spanText(span)}`, onClear: () => setSpan(NO_SPAN) }] : []),
            ...(upOn ? [{ key: "up", label: `Uploaded: ${[isOpen(upSpan) ? "" : spanText(upSpan), isFullDay(upHours) ? "" : timeText(upHours)].filter(Boolean).join(" · ")}`, onClear: () => { setUpSpan(NO_SPAN); setUpHours(FULL_DAY); } }] : []),
            ...(dow !== "all" ? [{ key: "dow", label: dowText(dow), onClear: () => setDow("all") }] : []),
            ...(cols.outlet ? [{ key: "outlet", label: `Outlet: ${cols.outlet}`, onClear: () => setCol("outlet", "") }] : []),
            ...(cols.by ? [{ key: "by", label: `Uploaded by: ${cols.by === NO_UPLOADER ? "not recorded" : cols.by}`, onClear: () => setCol("by", "") }] : []),
            ...TRI_COLUMNS.filter((c) => cols[c.key] !== "all").map((c) => ({ key: c.key, label: `${c.label}: ${triWord(cols[c.key], c.key)}`, onClear: () => setCol(c.key, "all") })),
            ...(q ? [{ key: "q", label: `Search: “${q}”`, onClear: () => setQ("") }] : []),
          ]}
          onClearAll={clearFilters}
        >
          <FilterSearch value={q} onChange={setQ} placeholder="Search anything: outlet, date, uploader, file" />
          <FilterSelect
            boxed
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              { value: "all", label: "All records", meta: String(rows.length) },
              { value: "missing", label: "Something missing", meta: String(missing) },
              { value: "ok", label: "Complete", meta: String(rows.length - missing) },
            ]}
          />
          <FilterSelect boxed label="Outlet" value={cols.outlet || ANY} onChange={(v) => setCol("outlet", v === ANY ? "" : v)} options={outletOptions} />
          <DateRangeFilter label="Dates" value={span} onChange={setSpan} min={min} max={max} dow={dow} onDowChange={setDow} presets={presets} hideTime />
          <DateRangeFilter label="Uploaded" value={upSpan} onChange={setUpSpan} min={upMin} max={max} hours={upHours} onHoursChange={setUpHours} timeNote="Shows only the files uploaded in these hours, by the time shown in the Uploaded column." marked={upDays} markedLabel="Day files were uploaded" />
        </FilterBar>

        <Card className="gap-0 p-0 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
            <p aria-live="polite" className="text-sm">
              <b className="text-base font-semibold tabular-nums">
                {filtered.length.toLocaleString("en")} {filtered.length === 1 ? "outlet day" : "outlet days"}
              </b>
              <span className="text-muted-foreground tabular-nums">
                {" "}
                · {shownDays.toLocaleString("en")} calendar {shownDays === 1 ? "day" : "days"} · {shownOutlets} {shownOutlets === 1 ? "outlet" : "outlets"}
                {shownMissing ? ` · ${shownMissing.toLocaleString("en")} with a file missing` : ""}
              </span>
            </p>
            {narrowed ? (
              <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : null}
          </div>
          <div className="overflow-x-auto px-2 pb-2">
            <Table className="min-w-[1120px]">
              <TableHeader>
                <TableRow>
                  <SortHead label="Day" sortKey="date" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                  <SortHead label="Outlet" sortKey="outlet" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                  <SortHead label="POS sales" sortKey="sales" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                  <SortHead label="Channels" sortKey="channels" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                  <SortHead label="Stock count" sortKey="count" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                  <SortHead label="Movement" sortKey="movement" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                  <SortHead label="GRN" sortKey="grn" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                  <SortHead label="Item sales" sortKey="itemSales" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                  <SortHead label="Items" sortKey="items" sort={view.sort} onSort={view.toggleSort} className="text-right" />
                  <SortHead label="Uploaded" sortKey="at" sort={view.sort} onSort={view.toggleSort} className="text-left" />
                  <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.rows.map((r) => (
                  <TableRow key={r.key}>
                    <TableCell className="pl-3 tabular-nums">
                      {fmtD(r.date)}
                      {r.sample ? <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium">Sample</span> : null}
                    </TableCell>
                    <TableCell className="font-medium" title={r.files.join("\n")}>{r.outlet}</TableCell>
                    <TableCell><CheckStatus ok={r.sales} yes="Loaded" no="Missing" /></TableCell>
                    <TableCell>
                      {r.chs.length ? (
                        <span className="flex items-center gap-3 whitespace-nowrap">
                          {r.chs.map((k) => (
                            <ChannelLogo key={k} channel={CHANNEL_BY_KEY[k]} size="chip" />
                          ))}
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">None</span>
                      )}
                    </TableCell>
                    <TableCell><CheckStatus ok={r.count} yes="Loaded" no="Missing" /></TableCell>
                    <TableCell><CheckStatus ok={r.movement} yes="Loaded" no="Missing" /></TableCell>
                    <TableCell>{r.grn ? <CheckStatus ok yes="Loaded" no="" /> : <span className="text-sm text-muted-foreground">None</span>}</TableCell>
                    <TableCell>
                      {r.itemSales === "saved" ? (
                        <Tip text={`${r.itemBills.toLocaleString("en-MY")} ${r.itemBills === 1 ? "bill" : "bills"}, RM ${r.itemNet.toLocaleString("en-MY", { maximumFractionDigits: 0 })} item sales, ${r.itemKinds} different items. From the Zeoniq receipts.`}>
                          <span className="flex items-center gap-2 whitespace-nowrap">
                            <SourceLogo src="/logos/zeoniq.png" name="Zeoniq" />
                            {r.itemBills ? <span className="text-xs text-muted-foreground tabular-nums">{r.itemBills.toLocaleString("en-MY")} {r.itemBills === 1 ? "bill" : "bills"}</span> : null}
                          </span>
                        </Tip>
                      ) : r.itemSales === "read" ? (
                        <span className="text-xs text-muted-foreground">Read, not saved</span>
                      ) : (
                        <span className="text-sm text-muted-foreground">None</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.items}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {r.by ? <span className="block text-sm text-foreground">{r.by}</span> : null}
                      {fmtTs(r.at) || (r.by ? "" : "–")}
                    </TableCell>
                    <TableCell className="pr-3 text-right">
                      {isAdmin ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            const yes = await confirmDialog({ title: `Delete ${r.outlet}, ${fmtD(r.date)}?`, text: "This removes the day for everyone and cannot be undone.", confirmText: "Delete day", danger: true });
                            if (yes) await deleteDay(r.key);
                          }}
                        >
                          Delete
                        </Button>
                      ) : pending.has(r.key) ? (
                        <span className="text-xs font-medium text-muted-foreground">Delete requested</span>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            const yes = await confirmDialog({ title: `Ask an admin to delete ${r.outlet}, ${fmtD(r.date)}?`, text: "Nothing is removed until an admin approves.", confirmText: "Send request" });
                            if (yes) await requestDelete(r.key);
                          }}
                        >
                          Request delete
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {!filtered.length ? (
              <div className="px-4 py-12 text-center">
                <p className="font-semibold">{rows.length ? "No records match these filters" : "No data saved yet"}</p>
                <p className="mt-1 text-sm text-muted-foreground">{rows.length ? "" : "Upload files above."}</p>
                {rows.length ? (
                  <Button variant="outline" className="mt-4" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
          <TablePagination view={view} noun="outlet days" note="Each row is one outlet on one day. Loaded means the file for that source is in. Channels is optional. Item sales shows the platforms whose item data is saved for the day. Hover an outlet to see the files that made the day." />
        </Card>
      </section>
    </>
  );
}
