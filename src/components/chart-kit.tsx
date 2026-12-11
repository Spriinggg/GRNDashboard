"use client";

import { cn } from "@/lib/utils";

// Small pieces the anomaly charts share: axis and tooltip styling, number formats and a legend whose swatches are drawn like the marks.
export const axis = { fontSize: 12, fill: "var(--muted-foreground)" } as const;
export const box = { background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 } as const;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dm = (iso: string) => `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]}`;
export const formatRm = (n: number) => `RM ${Math.round(Math.abs(n)).toLocaleString("en")}`;
export const signed = (n: number) => `${n < 0 ? "−" : "+"}${formatRm(n)}`;
export const compact = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)));
export const qty = (n: number) => (Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en") : String(Math.round(n * 100) / 100));

// Every axis has a title that names what is on it and its unit, for example "Net sales (RM)" (DESIGN.md 6.7). The numbers on the axis may then be bare.
const axisTitle = { fontSize: 12, fontWeight: 500, fill: "var(--muted-foreground)", textAnchor: "middle" } as const;
export const xTitle = (text: string) => ({ value: text, position: "insideBottom" as const, offset: 2, style: axisTitle });
export const yTitle = (text: string, side: "left" | "right" = "left") => ({ value: text, angle: side === "left" ? -90 : 90, position: side === "left" ? ("insideLeft" as const) : ("insideRight" as const), offset: 4, style: axisTitle });
export const X_H = 48; // height of an x axis with its title under the tick labels
export const X_H_ONLY = 24; // height of an axis that shows only a title (the value axis of a horizontal bar chart)

// A mark in the legend drawn like the mark in the chart, so the legend and the chart read the same.
export function Swatch({ kind }: { kind: "short" | "left" | "over" | "danger" | "dot" | "system" | "counted" | "typical" | "short-line" | "over-line" | "dot-danger" | "dot-over" }) {
  if (kind === "dot-danger" || kind === "dot-over") return <i aria-hidden className={cn("inline-block size-3 rounded-full", kind === "dot-danger" ? "bg-danger" : "bg-success")} />;
  if (kind === "short-line" || kind === "over-line")
    return (
      <i aria-hidden className="relative inline-block h-0 w-5 border-t-[3px]" style={{ borderColor: kind === "short-line" ? "var(--danger)" : "var(--success)" }}>
        <b className="absolute -top-[6px] left-1/2 size-2.5 -translate-x-1/2 rounded-full" style={{ background: kind === "short-line" ? "var(--danger)" : "var(--success)" }} />
      </i>
    );
  if (kind === "system" || kind === "counted" || kind === "typical")
    return <i aria-hidden className={cn("inline-block h-0 w-5 border-t-2", kind === "system" && "border-muted-foreground", kind === "counted" && "border-primary", kind === "typical" && "border-dashed border-foreground/50")} />;
  return (
    <i
      aria-hidden
      className={cn("inline-block size-3", kind === "dot" ? "rounded-full" : "rounded-[3px]", kind === "short" && "bg-muted-foreground/40", kind === "over" && "bg-success", kind === "danger" && "bg-danger", kind === "dot" && "bg-primary", kind === "left" && "border border-primary")}
      style={kind === "left" ? { backgroundImage: "repeating-linear-gradient(45deg, var(--primary) 0 2px, transparent 2px 5px)" } : undefined}
    />
  );
}
// An entry is one of the ready-made marks above, or any colour drawn as a box, a dot, a line or a dashed line.
export type LegendItem = { kind: Parameters<typeof Swatch>[0]["kind"]; label: string } | { color: string; shape?: "box" | "dot" | "line" | "dash"; label: string };
function Mark({ item }: { item: LegendItem }) {
  if ("kind" in item) return <Swatch kind={item.kind} />;
  const shape = item.shape ?? "box";
  if (shape === "line" || shape === "dash") return <i aria-hidden className="inline-block h-0 w-5 border-t-[3px]" style={{ borderColor: item.color, borderStyle: shape === "dash" ? "dashed" : "solid" }} />;
  return <i aria-hidden className={cn("inline-block size-3", shape === "dot" ? "rounded-full" : "rounded-[3px]")} style={{ background: item.color }} />;
}
export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5">
          <Mark item={i} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
