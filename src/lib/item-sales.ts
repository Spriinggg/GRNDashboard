"use client";

import { useEffect, useState } from "react";
import type { DateSpan } from "@/lib/date-span";

// Item sales from the Zeoniq receipt reports, added up for the whole chain: one row for each item, with a figure for each month.
// The file is public/data/item-sales.json (built by a script from the receipt reports, see its `source` field). It is small, so it is read
// once from the site and never from the database.

export type ItemRow = {
  name: string; // the item without its SKU code, size words are kept
  sku: string;
  category: string;
  size: string; // "Personal", "Regular", "Large" or "" when the item has none
  sub?: string; // the category in the file when the page groups it under a bigger one (Drinks under Sides)
  u: number[]; // units sold in each month
  n: number[]; // net sales in each month, RM (after discount, before SST and service charge)
  o: number[]; // outlets that sold the item in each month
};

export type ItemSalesData = {
  generated: string;
  source: string;
  sample?: boolean; // true while the file holds made-up numbers: the page then carries the Sample data marker (DESIGN.md 6.9)
  months: string[]; // "2026-01", "2026-02", ...
  outlets: number;
  items: ItemRow[];
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthShort = (ym: string) => MON[+ym.slice(5, 7) - 1];
export const monthLong = (ym: string) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;

export const rm = (n: number) => `RM ${Math.round(n).toLocaleString("en")}`;
export const units = (n: number) => Math.round(n).toLocaleString("en");
// A number that is ringgit or a quantity always carries its unit, so it is read the same everywhere (DESIGN.md 6.7).
export const qty = (n: number) => `${units(n)} units`;
export const rmu = (n: number) => `RM ${n.toFixed(2)}`;
export const rmShort = (n: number) => `RM ${short(n)}`;
// 1.2m, 340k, 950: for axes and tight spaces.
export const short = (n: number) => (n >= 1e6 ? `${Math.round(n / 1e4) / 100}m` : n >= 1e3 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)));

// The channels an item can be sold through. Each channel has its own file of the same shape (ItemSalesData), so a new channel adds a file and
// never changes the shape. `file` is null while that channel's item parser is not built: nothing is fetched for it and the page says "not loaded".
// To switch a channel on, build its file and put the path here.
// Item sales has no real data yet (the item parser and its tables are planned in ITEM_SALES_PLAN.md). While this is false the page ships empty with a
// "Not implemented yet" notice, and nothing is fetched. Set it to true only when the page reads real data (Gate 4 of the plan).
export const ITEM_SALES_READY = false;

export type ItemChannel = "pos" | "app" | "grab" | "shopee" | "panda";
export const ITEM_CHANNELS: { key: ItemChannel; label: string; file: string | null }[] = [
  { key: "pos", label: "POS (Zeoniq)", file: "/data/item-sales.json" },
  { key: "app", label: "US Pizza App", file: null },
  { key: "grab", label: "GrabFood", file: null },
  { key: "shopee", label: "ShopeeFood", file: null },
  { key: "panda", label: "foodpanda", file: null },
];

// Adds the channels together: the same item (SKU and name) is summed month by month, and the months of every file are lined up by name.
// Outlets are not additive across channels (the same outlet sells through several), so the figure kept is the largest one.
export function mergeItemSales(list: ItemSalesData[]): ItemSalesData {
  if (list.length === 1) return list[0];
  const months = [...new Set(list.flatMap((d) => d.months))].sort();
  const at = (d: ItemSalesData) => months.map((m) => d.months.indexOf(m));
  const rows = new Map<string, ItemRow>();
  for (const d of list) {
    const idx = at(d);
    const pick = (a: number[], i: number) => (idx[i] >= 0 ? (a[idx[i]] ?? 0) : 0);
    for (const it of d.items) {
      const key = it.sku + "|" + it.name;
      const row = rows.get(key) ?? { ...it, u: months.map(() => 0), n: months.map(() => 0), o: months.map(() => 0) };
      months.forEach((_, i) => {
        row.u[i] += pick(it.u, i);
        row.n[i] += pick(it.n, i);
        row.o[i] = Math.max(row.o[i], pick(it.o, i));
      });
      rows.set(key, row);
    }
  }
  return { generated: list.map((d) => d.generated).sort().at(-1) ?? "", source: list.map((d) => d.source).join("; "), sample: list.some((d) => d.sample) || undefined, months, outlets: Math.max(...list.map((d) => d.outlets)), items: [...rows.values()] };
}

// Loads the file of every channel that has one. A channel that fails to load is left out and reported in `error`; the POS file is the one the page cannot do without.
export function useItemSales() {
  const [state, setState] = useState<{ byChannel: Partial<Record<ItemChannel, ItemSalesData>>; error: string | null; ready: boolean }>({ byChannel: {}, error: null, ready: false });
  useEffect(() => {
    if (!ITEM_SALES_READY) {
      setState({ byChannel: {}, error: null, ready: true });
      return;
    }
    let live = true;
    Promise.all(
      ITEM_CHANNELS.filter((c) => c.file).map((c) =>
        fetch(c.file!)
          .then((r) => (r.ok ? (r.json() as Promise<ItemSalesData>) : Promise.reject(new Error(`${c.label}: HTTP ${r.status}`))))
          .then((data) => [c.key, data] as const),
      ),
    )
      .then((pairs) => live && setState({ byChannel: Object.fromEntries(pairs), error: null, ready: true }))
      .catch((e: Error) => live && setState({ byChannel: {}, error: e.message, ready: true }));
    return () => {
      live = false;
    };
  }, []);
  return state;
}

export const sum = (a: number[], from: number, to: number) => {
  let s = 0;
  for (let i = from; i <= to; i++) s += a[i] ?? 0;
  return s;
};

// The page shows four groups: Pizza, Sides (also the solo meals, drinks, desserts and add-ons), Pasta, and Combos and deals. A combo is sold at its own
// price, so it is a group like the others.
export const COMBOS = "Combos and deals";
export const groupOf = (category: string): string => (category === "Pizza" || category === "Pasta" || category === COMBOS ? category : "Sides");

// The data is monthly, so a date range snaps to whole months: any month the dates touch is included.
export const monthStart = (ym: string) => `${ym}-01`;
export const monthEnd = (ym: string) => `${ym}-${String(new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate()).padStart(2, "0")}`;
export function spanToRange(span: DateSpan, months: string[]): [number, number] {
  const last = months.length - 1;
  let a = span.from ? months.findIndex((m) => monthEnd(m) >= span.from) : 0;
  let b = span.to ? months.length - 1 - [...months].reverse().findIndex((m) => monthStart(m) <= span.to) : last;
  if (a < 0) a = last;
  if (b > last || b < 0 || b > months.length) b = last;
  return a <= b ? [a, b] : [0, last];
}

// What is on the same bill, from the receipt reports (bills, not items). Built by a script next to item-sales.json.
export type BasketData = {
  generated: string;
  bills: number; // bills counted
  months: string[];
  billsByMonth: number[];
  itemsPerBill: number[]; // distinct menu items on a bill, by month
  valuePerBill: number[]; // net sales of a bill, RM, by month
  items: Record<string, { b: number; i: number; v: number; p: [string, number, number][] }>; // by item name: bills, items per bill with it, RM per bill with it, partners [name, bills together, lift]
};

export function useBaskets() {
  const [data, setData] = useState<BasketData | null>(null);
  useEffect(() => {
    if (!ITEM_SALES_READY) return;
    let live = true;
    fetch("/data/item-baskets.json")
      .then((r) => (r.ok ? (r.json() as Promise<BasketData>) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => live && setData(d))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, []);
  return data;
}
