"use client";

import { useEffect, useState } from "react";
import type { DateSpan } from "@/lib/date-span";
import { supabase } from "@/lib/supabase";
import { monthAxisTitle, monthIndex, monthTicks } from "@/lib/today";
import { DUMMY_ITEM_SALES } from "@/lib/item-sales-dummy";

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
const monthNumber = (ym: string) => monthIndex(+ym.slice(0, 4), +ym.slice(5, 7) - 1);
/** The names under the bars of a month chart: "Jan" while the months are in one year, "Jan 27" when they cross into another. */
export const monthTicksOf = (yms: string[]) => monthTicks(yms.map(monthNumber));
/** The title of a month axis: "Month, 2026", or both ends when the months cross into another year. */
export const monthAxisTitleOf = (yms: string[]) => (yms.length ? monthAxisTitle(monthNumber(yms[0]), monthNumber(yms[yms.length - 1])) : "Month");
export const monthLong = (ym: string) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;

export const rm = (n: number) => `RM ${Math.round(n).toLocaleString("en")}`;
export const units = (n: number) => Math.round(n).toLocaleString("en");
// A number that is ringgit or a quantity always carries its unit, so it is read the same everywhere (DESIGN.md 6.7).
export const qty = (n: number) => `${units(n)} units`;
export const rmu = (n: number) => `RM ${n.toFixed(2)}`;
export const rmShort = (n: number) => `RM ${short(n)}`;
// 1.2m, 340k, 950: for axes and tight spaces.
export const short = (n: number) => (n >= 1e6 ? `${Math.round(n / 1e4) / 100}m` : n >= 1e3 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)));

// The channels an item can be sold through. Every channel is a `platform` of the same tables (item_sales_month, read by item_sales_page), so a new
// channel adds rows and never changes the shape. `platform` is null while that channel's item parser is not built: nothing is read for it and the page
// says "not loaded". To switch a channel on, build its parser (it saves under its platform) and put the platform here.
// The page reads Supabase (supabase/migrations/20261214035644_create_item_sales.sql). Without Supabase (no .env) there is nothing to read: the page ships
// empty with a notice and nothing is fetched.
export const ITEM_SALES_READY = !!supabase;
// Local dev server with no Supabase: show made-up sample figures (marked "Sample data") instead of an empty page. Never in a production build.
export const SHOW_DUMMY = !supabase && process.env.NODE_ENV !== "production";

export type ItemChannel = "pos" | "app" | "grab" | "shopee" | "panda";
export const ITEM_CHANNELS: { key: ItemChannel; label: string; platform: string | null }[] = [
  { key: "pos", label: "POS (Zeoniq)", platform: "pos" },
  { key: "app", label: "US Pizza App", platform: null },
  { key: "grab", label: "GrabFood", platform: null },
  { key: "shopee", label: "ShopeeFood", platform: null },
  { key: "panda", label: "foodpanda", platform: null },
];

/** What item_sales_page returns, as the page uses it. `source` says where the figures come from. */
export function itemSalesFromRpc(json: unknown, source: string, generated = new Date().toISOString().slice(0, 10)): ItemSalesData {
  const j = (json ?? {}) as { months?: string[]; outlets?: number; items?: ItemRow[] };
  return { generated, source, months: j.months ?? [], outlets: j.outlets ?? 0, items: (j.items ?? []).map((it) => ({ ...it, sku: it.sku ?? "", size: it.size ?? "" })) };
}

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

// Reads every channel that has a platform. A channel that fails to load is left out and reported in `error`; the POS channel is the one the page cannot do without.
export function useItemSales() {
  const [state, setState] = useState<{ byChannel: Partial<Record<ItemChannel, ItemSalesData>>; error: string | null; ready: boolean }>({ byChannel: {}, error: null, ready: false });
  useEffect(() => {
    if (!ITEM_SALES_READY || !supabase) {
      // No Supabase: empty, except on the local dev server, which shows made-up sample figures so the layout can be looked at.
      setState({ byChannel: SHOW_DUMMY ? { pos: DUMMY_ITEM_SALES } : {}, error: null, ready: true });
      return;
    }
    let live = true;
    const db = supabase;
    Promise.all(
      ITEM_CHANNELS.filter((c) => c.platform).map(async (c) => {
        const { data, error } = await db.rpc("item_sales_page", { p_platforms: [c.platform] });
        if (error) throw new Error(`${c.label}: ${error.message}`);
        const d = itemSalesFromRpc(data, c.key === "pos" ? "the Zeoniq receipts of the 46 HQ outlets" : c.label);
        return [c.key, d] as const;
      }),
    )
      .then((pairs) => live && setState({ byChannel: Object.fromEntries(pairs.filter(([, d]) => d.items.length)), error: null, ready: true }))
      .catch((e: Error) => live && setState({ byChannel: {}, error: e.message, ready: true }));
    return () => {
      live = false;
    };
  }, []);
  return state;
}

/** What item_sales_span returns: the totals over a range of dates and the items with the most net sales. */
export type ItemSpan = { units: number; net: number; bills: number; outlets: number; items: { name: string; u: number; n: number }[] };

const num = (v: unknown) => Number(v ?? 0) || 0;
function itemSpanFromRpc(json: unknown): ItemSpan {
  const j = (json ?? {}) as { units?: unknown; net?: unknown; bills?: unknown; outlets?: unknown; items?: { name: string; u: unknown; n: unknown }[] };
  return { units: num(j.units), net: num(j.net), bills: num(j.bills), outlets: num(j.outlets), items: (j.items ?? []).map((i) => ({ name: i.name, u: num(i.u), n: num(i.n) })) };
}

// An open end of a range (no date) reads as every date.
const FROM_ALL = "1900-01-01";
const TO_ALL = "2999-12-31";

/**
 * The item sales of a range of dates, for the Dashboard card (the item_sales_span function, read from the day table). `outlets` limits it to those outlet
 * keys, or null for every outlet. `before` is the same figures for the range of dates before, for the change; it is null when there is none.
 * The figures belong to the range they were read for: while a new range loads, `data` is null (never the figures of the range before, which would sit under
 * the wrong dates), and `loading` is true.
 */
export function useItemSalesSpan(span: DateSpan, prev: DateSpan | null, outlets: string[] | null) {
  const [state, setState] = useState<{ key: string; data: ItemSpan | null; before: ItemSpan | null; error: string | null } | null>(null);
  const outletKey = outlets ? outlets.join(",") : null;
  const from = span.from || FROM_ALL;
  const to = span.to || TO_ALL;
  const pFrom = prev ? prev.from || FROM_ALL : null;
  const pTo = prev ? prev.to || TO_ALL : null;
  const key = `${from}|${to}|${pFrom}|${pTo}|${outletKey}`;
  useEffect(() => {
    if (!ITEM_SALES_READY || !supabase) {
      setState({ key, data: null, before: null, error: null });
      return;
    }
    let live = true;
    const db = supabase;
    const p_outlets = outletKey === null ? null : outletKey ? outletKey.split(",") : [];
    const read = async (a: string, b: string, limit: number) => {
      const { data, error } = await db.rpc("item_sales_span", { p_from: a, p_to: b, p_outlets, p_platforms: ["pos"], p_limit: limit });
      if (error) throw new Error(error.message);
      return itemSpanFromRpc(data);
    };
    Promise.all([read(from, to, 5), pFrom && pTo ? read(pFrom, pTo, 0) : Promise.resolve(null)])
      .then(([data, before]) => live && setState({ key, data, before, error: null }))
      .catch((e: Error) => live && setState({ key, data: null, before: null, error: e.message }));
    return () => {
      live = false;
    };
  }, [key, from, to, pFrom, pTo, outletKey]);
  const current = state && state.key === key ? state : null;
  return { data: current?.data ?? null, before: current?.before ?? null, error: current?.error ?? null, loading: !current };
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

// What is on the same bill, from the receipt reports (bills, not items). Read from Supabase by item_baskets_page.
export type BasketData = {
  generated: string;
  bills: number; // bills counted
  months: string[];
  billsByMonth: number[];
  itemsPerBill: number[]; // distinct menu items on a bill, by month
  valuePerBill: number[]; // net sales of a bill, RM, by month
  items: Record<string, { b: number; i: number; v: number; p: [string, number, number][] }>; // by item name: bills, items per bill with it, RM per bill with it, partners [name, bills together, lift]
};

/** What item_baskets_page returns, as the page uses it (the same shape as the old item-baskets.json). */
export function basketsFromRpc(json: unknown): BasketData | null {
  const j = json as Partial<BasketData> | null;
  if (!j || !Array.isArray(j.months) || !j.months.length || !j.items || !Object.keys(j.items).length) return null;
  return { generated: j.generated ?? "", bills: Number(j.bills ?? 0), months: j.months, billsByMonth: (j.billsByMonth ?? []).map(Number), itemsPerBill: (j.itemsPerBill ?? []).map(Number), valuePerBill: (j.valuePerBill ?? []).map(Number), items: j.items };
}

export function useBaskets() {
  const [data, setData] = useState<BasketData | null>(null);
  useEffect(() => {
    if (!ITEM_SALES_READY || !supabase) return;
    let live = true;
    supabase.rpc("item_baskets_page").then(({ data: d, error }) => {
      if (!live) return;
      if (error) console.error("item baskets", error);
      setData(error ? null : basketsFromRpc(d));
    });
    return () => {
      live = false;
    };
  }, []);
  return data;
}
