// What the "POS items" upload says to Supabase. Every call goes to the tables and functions of supabase/migrations/20261214035644_create_item_sales.sql.
// Without Supabase (no .env) `itemDbOn` is false and nothing here is called: the Upload page only reads and reports the files.

import { supabase } from "./supabase";
import type { DayMeta, FileMeta } from "./item-sales-upload";

export const itemDbOn = !!supabase;
const db = () => {
  if (!supabase) throw new Error("Supabase is not connected.");
  return supabase;
};
const ok = <T,>(r: { data: T | null; error: { message: string; code?: string } | null }): T => {
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code });
  return r.data as T;
};

/** The catalog names with their categories, or null when the table cannot be read (the bundled list is used then). */
export async function fetchCatalog(): Promise<{ names: string[]; category: Record<string, string> } | null> {
  if (!supabase) return null;
  const names: string[] = [];
  const category: Record<string, string> = {};
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("item_catalog").select("name, category").order("name").range(from, from + 999);
    if (error || !data) return null;
    for (const r of data as { name: string; category: string }[]) { names.push(r.name); category[r.name] = r.category; }
    if (data.length < 1000) break;
  }
  return names.length ? { names, category } : null;
}

/** The status of one file by its hash, or null when it was never uploaded. */
export async function fetchFile(hash: string): Promise<{ status: "pending" | "saved" | "blocked"; pairsDone: boolean; statsDone: boolean } | null> {
  const d = ok(await db().from("item_files").select("status, pairs_done, stats_done").eq("hash", hash).maybeSingle());
  const r = d as { status: "pending" | "saved" | "blocked"; pairs_done: boolean; stats_done: boolean } | null;
  return r ? { status: r.status, pairsDone: !!r.pairs_done, statsDone: !!r.stats_done } : null;
}

/** The files that cover any day between `from` and `to` ("yyyy-mm-dd"), saved or still pending, except `hash` itself. */
export async function fetchOverlappingFiles(from: string, to: string, hash: string): Promise<FileMeta[]> {
  const d = ok(await db().from("item_files").select("hash, name, days").in("status", ["pending", "saved"]).lte("date_from", to).gte("date_to", from).neq("hash", hash));
  return (d as { hash: string; name: string; days: DayMeta[] }[]).map((r) => ({ hash: r.hash, name: r.name, days: Array.isArray(r.days) ? r.days : [] }));
}

export type FileRecord = { hash: string; name: string; platform: string; filters: string; layout: string; lines: number; bills: number; date_from: string; date_to: string; days: DayMeta[] };

/** Writes (or rewrites) the ledger row of a file as `pending`. A file is `saved` only when finishFile is called, as the last write. */
export async function startFile(rec: FileRecord): Promise<void> {
  ok(await db().from("item_files").upsert({ ...rec, status: "pending", note: "" }, { onConflict: "hash" }));
}
export async function finishFile(hash: string): Promise<void> {
  ok(await db().from("item_files").update({ status: "saved", saved_at: new Date().toISOString() }).eq("hash", hash));
}
export async function blockFile(rec: FileRecord, note: string): Promise<void> {
  ok(await db().from("item_files").upsert({ ...rec, status: "blocked", note }, { onConflict: "hash" }));
}

export async function saveDay(a: { file: string; key: string; outlet: string; date: string; items: Record<string, [number, number]>; bills: number; lines: number; continued: boolean }): Promise<boolean> {
  const r = ok(await db().rpc("save_item_day", { p_file: a.file, p_outlet_key: a.key, p_outlet: a.outlet, p_date: a.date, p_platform: "pos", p_items: a.items, p_bills: a.bills, p_lines: a.lines, p_continued: a.continued }));
  return !!r;
}
export async function rebuildMonth(month: string): Promise<number> {
  return Number(ok(await db().rpc("rebuild_item_month", { p_month: month })) ?? 0);
}
export async function stagePairs(file: string, chunk: number, items: Record<string, number>, pairs: [string, string, number][]): Promise<void> {
  ok(await db().rpc("stage_item_pairs", { p_file: file, p_chunk: chunk, p_items: items, p_pairs: pairs }));
}
/** Adds the basket sums of a file (items on a bill and the net of a bill, for each item and each month), once for each file. */
export async function addBasketStats(file: string, items: Record<string, [number, number]>, months: Record<string, [number, number, number]>): Promise<boolean> {
  return !!ok(await db().rpc("add_basket_stats", { p_file: file, p_items: items, p_months: months }));
}
export async function commitPairs(file: string, bills: number): Promise<boolean> {
  return !!ok(await db().rpc("commit_item_pairs", { p_file: file, p_bills: bills }));
}

export type ItemDay = { id: string; platform: string; bills: number; items: number; net: number };

/**
 * Every outlet and day that has item sales ("OUTLETKEY|yyyy-mm-dd", for each platform) with its bills, number of different items and net sales,
 * for the Item sales column of the table. Read from the light view in windows of 7 days (about 330 rows each) so no request gets near the
 * statement timeout, whatever the number of days saved.
 */
export async function fetchItemDays(): Promise<ItemDay[]> {
  if (!supabase) return [];
  const db0 = supabase;
  const day = 86400000;
  const start = Date.UTC(2026, 0, 1);
  const end = Date.now() + day;
  const windows: [string, string][] = [];
  for (let t = start; t < end; t += 7 * day) windows.push([new Date(t).toISOString().slice(0, 10), new Date(t + 7 * day).toISOString().slice(0, 10)]);
  const out: ItemDay[] = [];
  for (let i = 0; i < windows.length; i += 4) {
    const parts = await Promise.all(
      windows.slice(i, i + 4).map(async ([from, to]) => {
        const { data, error } = await db0.from("item_sales_day_light").select("outlet_key, date_iso, platform, bills, n_items, net").gte("date_iso", from).lt("date_iso", to).limit(1000);
        if (error || !data) return [];
        return data as { outlet_key: string; date_iso: string; platform: string; bills: number; n_items: number; net: number | string }[];
      }),
    );
    for (const rows of parts) for (const r of rows) out.push({ id: `${r.outlet_key}|${r.date_iso}`, platform: r.platform, bills: Number(r.bills) || 0, items: Number(r.n_items) || 0, net: Number(r.net) || 0 });
  }
  return out;
}
