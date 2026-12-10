"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { ChannelLogo } from "@/components/channel-parts";
import { fmtFull } from "@/components/drill-chart";
import { FEE_PARTS } from "@/components/fee-breakdown";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CHANNELS, collectedOf, feesOf, keptOf, settlementOf } from "@/lib/channel-mock";
import type { Channel, ChannelKey, DeriveRow } from "@/lib/channel-mock";
import { cn } from "@/lib/utils";

const pct = (v: number, of: number) => (of ? `${((v / of) * 100).toFixed(1)}%` : "0%");
// 4,407,171 reads 4.41m, 578,621 reads 579k. The axis uses one decimal so the ticks stay short.
const short = (v: number, decimals = 2) => {
  const a = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(decimals).replace(/\.?0+$/, "")}m`;
  if (a >= 1e3) return `${sign}${Math.round(a / 1e3)}k`;
  return `${sign}${Math.round(a)}`;
};

const sum = (rows: DeriveRow[]): DeriveRow => {
  const t: DeriveRow = { key: "walkin", gross: 0, discount: 0, net: 0, sc: 0, sst: 0, commission: 0, ads: 0, service: 0, gateway: 0, adjust: 0 };
  for (const r of rows) for (const k of ["gross", "discount", "net", "sc", "sst", "commission", "ads", "service", "gateway", "adjust"] as const) t[k] += r[k];
  return t;
};

// "total" is a running figure (gross sales, net sales, collected, net settlement); "minus" and "plus" are the steps between them.
type Step = { name: string; value: number; kind: "total" | "minus" | "plus"; feeShare: string | null };

// The whole path of a sale, one step each: gross sales, less the discount, net sales, plus the service charge and SST the
// customer pays, collected sales, less each fee, and what is left (net settlement). Net sales is the figure used everywhere
// else in the app (before SST and service charge). Service charge and SST are collected for others, so they are not income.
function stepsOf(r: DeriveRow): Step[] {
  const out: Step[] = [];
  const add = (name: string, value: number, kind: Step["kind"], feeShare: string | null = null) => out.push({ name, value, kind, feeShare });
  add("Gross sales", r.gross, "total");
  if (r.discount > 0.5) add("Discount", r.discount, "minus");
  add("Net sales", r.net, "total");
  if (r.sc > 0.5) add("Service charge", r.sc, "plus");
  if (r.sst > 0.5) add("SST", r.sst, "plus");
  const collected = collectedOf(r);
  add("Collected", collected, "total");
  const fees = feesOf(r);
  for (const p of FEE_PARTS) {
    const v = r[p.key];
    if (v < 0.5) continue;
    add(p.short, v, "minus", pct(v, fees));
  }
  add("Net settlement", collected - fees, "total");
  return out;
}

// Name, bar, amount and share of gross. The columns are fixed so every bar starts and ends in the same place and the bars can be compared.
// On a narrow screen the name and the amount share one line and the bar runs full width under them.
const ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 sm:grid-cols-[9rem_minmax(0,1fr)_6.5rem_3.5rem]";

function TipLine({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex justify-between gap-6 tabular-nums">
      <span className="opacity-70">{label}</span>
      <b className="font-semibold">{value}</b>
    </p>
  );
}

function StepRow({ s, subject, channel, maxStep, final }: { s: Step; subject: DeriveRow; channel: Channel | null; maxStep: number; final: boolean }) {
  const total = s.kind === "total";
  const sign = s.kind === "minus" ? "−" : s.kind === "plus" ? "+" : "";
  const amount = `${sign}${fmtFull("sales", s.value)}`;
  const tone = s.kind === "minus" ? "text-danger" : s.kind === "plus" ? "text-success" : "text-foreground";
  const ofGross = pct(s.value, subject.gross);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <li
            tabIndex={0}
            aria-label={`${s.name}: ${amount}, ${ofGross} of gross sales`}
            className={cn(ROW, "rounded-lg px-3 outline-none focus-visible:ring-2 focus-visible:ring-ring", total ? "bg-muted/50 py-2.5" : "py-1.5 hover:bg-muted/50", final && "border-l-4 border-primary bg-muted")}
          />
        }
      >
        {total ? (
          <>
            <span className="text-sm font-semibold sm:col-span-2">{s.name}</span>
            <b className="text-right text-sm font-semibold tabular-nums">{amount}</b>
          </>
        ) : (
          <>
            <span className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
              <i aria-hidden className={cn("grid size-4 shrink-0 place-items-center rounded-full text-[11px] leading-none font-semibold not-italic", s.kind === "minus" ? "bg-danger-soft text-danger" : "bg-success-soft text-success")}>
                {sign}
              </i>
              <span className="truncate">{s.name}</span>
            </span>
            <span aria-hidden className="order-last col-span-2 mt-1 h-2 rounded-full bg-muted sm:order-none sm:col-span-1 sm:mt-0">
              <i className={cn("block h-full rounded-full", s.kind === "minus" ? "bg-danger/70" : "bg-success/70")} style={{ width: `${Math.max((s.value / maxStep) * 100, 2)}%` }} />
            </span>
            <b className={cn("text-right text-sm font-semibold tabular-nums", tone)}>{amount}</b>
          </>
        )}
        <span aria-hidden className="hidden text-right text-xs text-muted-foreground tabular-nums sm:block">
          {ofGross}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" align="end" className="min-w-52 flex-col items-stretch gap-1.5 py-2.5 text-left">
        <p className="font-semibold">{channel ? `${channel.label} · ${s.name}` : s.name}</p>
        <TipLine label="Amount" value={fmtFull("sales", s.value)} />
        <TipLine label="Of gross sales" value={ofGross} />
        <TipLine label="Of net sales" value={pct(s.value, subject.net)} />
        {s.feeShare ? <TipLine label="Of all fees" value={s.feeShare} /> : null}
      </TooltipContent>
    </Tooltip>
  );
}

// The running figures stay as plain numbers, because gross sales, net sales, collected and net settlement sit within a few percent of
// each other and bars for them would all look the same. The bars are for the steps between them, sized against the largest step, so
// a small fee is still visible next to a big discount.
function Bridge({ steps, subject, channel }: { steps: Step[]; subject: DeriveRow; channel: Channel | null }) {
  const maxStep = Math.max(1, ...steps.filter((s) => s.kind !== "total").map((s) => s.value));
  const kept = keptOf(subject);
  return (
    <>
      <div className="flex flex-wrap items-end gap-x-5 gap-y-2 pb-1">
        <div>
          <p className="text-xs text-muted-foreground">Gross sales</p>
          <p className="text-2xl leading-tight font-semibold tabular-nums">{fmtFull("sales", subject.gross)}</p>
        </div>
        <span aria-hidden className="pb-1 text-xl text-muted-foreground">
          →
        </span>
        <div>
          <p className="text-xs text-muted-foreground">Net settlement</p>
          <p className="text-2xl leading-tight font-semibold tabular-nums">{fmtFull("sales", settlementOf(subject))}</p>
        </div>
        <span className="mb-1 ml-auto rounded-full bg-muted px-3 py-1 text-sm tabular-nums">
          <b className="font-semibold">{subject.gross ? `${(kept * 100).toFixed(1)}%` : "–"}</b> <span className="text-muted-foreground">kept</span>
        </span>
      </div>
      <ol className="flex flex-col gap-0.5" aria-label="Steps from gross sales to net settlement">
        {steps.map((s, i) => (
          <StepRow key={s.name} s={s} subject={subject} channel={channel} maxStep={maxStep} final={i === steps.length - 1} />
        ))}
      </ol>
    </>
  );
}

type TableLine = { op: "" | "−" | "=" | "+"; label: string; f: (r: DeriveRow) => number; kind: "plain" | "minus" | "plus" | "total" };
const TABLE_LINES: TableLine[] = [
  { op: "", label: "Gross sales", f: (r) => r.gross, kind: "plain" },
  { op: "−", label: "Discount", f: (r) => r.discount, kind: "minus" },
  { op: "=", label: "Net sales", f: (r) => r.net, kind: "total" },
  { op: "+", label: "Service charge", f: (r) => r.sc, kind: "plus" },
  { op: "+", label: "SST (tax)", f: (r) => r.sst, kind: "plus" },
  { op: "=", label: "Collected sales", f: (r) => collectedOf(r), kind: "total" },
  { op: "−", label: "Commission and fees", f: (r) => feesOf(r), kind: "minus" },
  { op: "=", label: "Net settlement", f: (r) => settlementOf(r), kind: "total" },
];
// Solid blends of the card colour (not see-through), so the sticky first column does not show the figures scrolling under it.
const TOTAL_BG = "bg-[color-mix(in_oklab,var(--muted)_55%,var(--card))]";
const ALL_BG = "bg-[color-mix(in_oklab,var(--muted)_30%,var(--card))]";

function KeptMeter({ r }: { r: DeriveRow }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="font-medium tabular-nums">{r.gross ? `${(keptOf(r) * 100).toFixed(1)}%` : "–"}</span>
      {r.gross ? (
        <span aria-hidden className="h-1.5 w-full max-w-24 rounded-full bg-muted">
          <i className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(Math.max(keptOf(r), 0), 1) * 100}%` }} />
        </span>
      ) : null}
    </div>
  );
}

// Every channel side by side. A deduction reads red and an addition green, the running figures sit on a tinted band, and the
// channel the chart is following is marked in its heading.
function ChannelTable({ live, all, active }: { live: DeriveRow[]; all: DeriveRow; active: ChannelKey | "all" }) {
  return (
    <div className="px-2 pb-4">
      <Table className="min-w-[760px] border-separate border-spacing-0">
        <TableHeader className="[&_tr]:border-b-0">
          <TableRow className="border-b-0 hover:bg-transparent">
            <TableHead className="sticky left-0 z-10 w-44 border-b bg-card pl-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">In ringgit</TableHead>
            {live.map((r) => (
              <TableHead key={r.key} className={cn("border-b-2 text-right", active === r.key ? "border-primary" : "border-border")}>
                <span className="inline-flex justify-end">
                  <ChannelLogo channel={CHANNELS.find((c) => c.key === r.key)!} size="chip" />
                </span>
              </TableHead>
            ))}
            <TableHead className={cn("border-b-2 pr-3 text-right font-semibold", ALL_BG, active === "all" ? "border-primary" : "border-border")}>All channels</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="[&_tr]:border-b-0">
          {TABLE_LINES.map(({ op, label, f, kind }, i) => {
            const total = kind === "total";
            const tone = kind === "minus" ? "text-danger" : kind === "plus" ? "text-success" : "";
            const closing = i === TABLE_LINES.length - 1; // the last line (net settlement) gets a rule above it, as the result of the table
            return (
              <TableRow key={label} className={cn("hover:bg-transparent", closing && "[&>td]:border-t-2 [&>td]:border-foreground/20")}>
                <TableCell className={cn("sticky left-0 z-10 py-2.5 pl-3", total ? cn("font-semibold", TOTAL_BG) : "bg-card text-muted-foreground")}>
                  <span aria-hidden className="mr-2 inline-block w-3 text-center">
                    {op}
                  </span>
                  {label}
                </TableCell>
                {live.map((r) => {
                  const v = f(r);
                  return (
                    <TableCell key={r.key} className={cn("py-2.5 text-right tabular-nums", total && cn("font-semibold", TOTAL_BG), v >= 0.5 && tone)}>
                      {v < 0.5 ? <span className="text-muted-foreground/60">–</span> : fmtFull("sales", v)}
                    </TableCell>
                  );
                })}
                <TableCell className={cn("py-2.5 pr-3 text-right tabular-nums", total ? "bg-muted font-semibold" : ALL_BG, f(all) >= 0.5 && tone)}>{fmtFull("sales", f(all))}</TableCell>
              </TableRow>
            );
          })}
          <TableRow className="hover:bg-transparent">
            <TableCell className="sticky left-0 z-10 border-t bg-card py-3 pl-3 text-muted-foreground">Kept, % of gross</TableCell>
            {live.map((r) => (
              <TableCell key={r.key} className="border-t py-3">
                <KeptMeter r={r} />
              </TableCell>
            ))}
            <TableCell className={cn("border-t py-3 pr-3", ALL_BG)}>
              <KeptMeter r={all} />
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

// From gross sales to net settlement for the channels chosen, and how much of each ringgit is kept. The list picks a channel and
// the chart shows its path. The full table is one click away, so the screen shows the shape first and the detail on demand.
export function DerivationExplorer({ rows, scope }: { rows: DeriveRow[]; scope: string }) {
  const [pick, setPick] = useState<ChannelKey | "all">("all");
  const live = rows.filter((r) => r.gross > 0 || feesOf(r) > 0); // a channel with fees but no sales is kept: the fees are real
  const active = pick !== "all" && live.some((r) => r.key === pick) ? pick : "all";
  const all = sum(live);
  const subject = active === "all" ? all : live.find((r) => r.key === active)!;
  const channel = active === "all" ? null : CHANNELS.find((c) => c.key === active)!;
  const steps = stepsOf(subject);
  const settle = settlementOf(subject);
  const list: { key: ChannelKey | "all"; r: DeriveRow }[] = [{ key: "all", r: all }, ...live.map((r) => ({ key: r.key as ChannelKey, r }))];

  if (!live.length) return <p className="p-6 text-center text-sm text-muted-foreground">Select a channel to see how its sales are kept.</p>;

  return (
    <section aria-label="From gross sales to net settlement">
      <div className="grid lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-3 border-b p-6 lg:col-span-5 lg:border-r lg:border-b-0">
          <div>
            <h2 className="text-base font-semibold">What is kept of every ringgit</h2>
            <p className="text-xs text-muted-foreground">
              {scope}. Of every RM 100 of gross sales, <b className="font-semibold text-foreground tabular-nums">RM {(keptOf(all) * 100).toFixed(1)}</b> is left after discount and fees. Click a channel to follow its sales.
            </p>
          </div>
          <ul className="flex flex-col gap-1" aria-label="Share of gross sales kept, by channel">
            {list.map(({ key, r }) => {
              const on = active === key;
              const ch = key === "all" ? null : CHANNELS.find((c) => c.key === key)!;
              const kept = keptOf(r);
              return (
                <li key={key}>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={`${ch ? ch.label : "All channels"}: ${(kept * 100).toFixed(1)}% of gross sales kept, net settlement ${fmtFull("sales", settlementOf(r))}. Show where its sales go`}
                    onClick={() => setPick(on && key !== "all" ? "all" : key)}
                    className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", on && "bg-muted")}
                  >
                    {ch ? <ChannelLogo channel={ch} /> : <span className="inline-flex h-8 w-24 shrink-0 items-center text-sm font-semibold">All channels</span>}
                    <span className="block h-3 min-w-0 flex-1 rounded-full bg-muted">
                      <i className={cn("block h-full rounded-full", on ? "bg-primary" : "bg-foreground/55")} style={{ width: `${Math.max(Math.min(kept, 1.05) * 100, 2)}%` }} />
                    </span>
                    <span className="w-20 shrink-0 text-right text-sm tabular-nums">
                      <b className="font-semibold">{r.gross ? `${(kept * 100).toFixed(1)}%` : "–"}</b>
                      <span className="block text-xs text-muted-foreground">RM {short(settlementOf(r))}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">Kept is net settlement as a share of gross sales. The app can read above 100% because it adds the service charge and SST it collects and pays no fee.</p>
        </div>

        <div className="flex min-w-0 flex-col gap-3 p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold">From gross sales to net settlement</h2>
            {channel ? <ChannelLogo channel={channel} size="chip" /> : <span className="text-sm text-muted-foreground">All channels</span>}
          </div>
          <p className="-mt-2 text-xs text-muted-foreground">In ringgit. Net sales is before SST and service charge. Collected is what the customers paid. Bars compare the steps with each other. Point at a step for the exact figures.</p>
          <p className="sr-only">{`Gross sales ${fmtFull("sales", subject.gross)}, discount ${fmtFull("sales", subject.discount)}, net sales ${fmtFull("sales", subject.net)}, collected ${fmtFull("sales", collectedOf(subject))}, fees ${fmtFull("sales", feesOf(subject))}, net settlement ${fmtFull("sales", settle)}.`}</p>
          <Bridge steps={steps} subject={subject} channel={channel} />
          <p className="text-xs text-muted-foreground">Service charge and SST are collected for others, so they are not income. They are left out of the Profit &amp; loss page, which starts from net sales.</p>
        </div>
      </div>

      <details className="group border-t">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-6 py-3 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
          Full table, every channel side by side
        </summary>
        <ChannelTable live={live} all={all} active={active} />
      </details>
    </section>
  );
}
