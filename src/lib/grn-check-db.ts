// Reads and writes the grn_check table (supabase/migrations/20261209_create_grn_check.sql). The rows come from src/lib/grn-check.ts.
// Saving never fails an upload: the full day is already saved by then, and the rows can be built again from it.
import { supabase } from "@/lib/supabase";
import { HQ, HQ_KEYS } from "@/lib/hq-outlets";
import { grnDayKey, isMissingTable } from "@/lib/day-summary";
import { withRetry } from "@/lib/retry";
import { GRN_COLUMNS, grnCheckRows, type DailyRoll, type GrnRow, type GrnStatus } from "@/lib/grn-check";
import type { Day } from "@/lib/types";

// Whether the table is there. It is learned from the first request and kept, so a missing table costs one failed request, not one per page.
let tableState: "unknown" | "yes" | "no" = "unknown";
// A function, so a check made after a request has run sees the answer that request found (a plain comparison would be narrowed by the one before it).
const gone = () => tableState === "no";
const note = (e: unknown) => {
  if (isMissingTable(e)) tableState = "no";
  return e;
};

const PAGE = 1000; // Supabase answers at most 1000 rows to one request
const IDS = 100; // ids in one delete request, so the address stays short
const INSERT = 500; // rows in one insert request

async function insertRows(rows: GrnRow[]) {
  for (let i = 0; i < rows.length; i += INSERT) {
    const { error } = await supabase!.from("grn_check").upsert(rows.slice(i, i + INSERT));
    if (error) throw error;
  }
}

/** Replaces the rows of these days with the ones the days give now (a re-upload can change a GRN or the movement). Never throws. */
export async function saveGrnChecks(days: [string, Day][]): Promise<void> {
  if (!supabase || gone() || !days.length) return;
  try {
    for (let i = 0; i < days.length; i += IDS) {
      const part = days.slice(i, i + IDS);
      const { error } = await supabase.from("grn_check").delete().in("day_id", part.map(([id]) => id));
      if (error) throw error;
      await insertRows(part.flatMap(([id, d]) => grnCheckRows(id, d)));
    }
    tableState = "yes";
  } catch (e) {
    note(e);
    if (!gone()) console.error("grn_check save", e);
  }
}

export async function deleteGrnChecks(dayId: string): Promise<void> {
  if (!supabase || gone()) return;
  const { error } = await supabase.from("grn_check").delete().eq("day_id", dayId);
  if (error && !isMissingTable(error)) console.error("grn_check delete", error);
  else if (error) note(error);
}

export async function clearGrnChecks(): Promise<void> {
  if (!supabase || gone()) return;
  const { error } = await supabase.from("grn_check").delete().neq("id", "__none__");
  if (error && !isMissingTable(error)) console.error("grn_check clear", error);
  else if (error) note(error);
}

export type GrnSort = { key: string; dir: "asc" | "desc" } | null;
export type GrnQuery = { from: string; to: string; outlet: string; status: GrnStatus | "all"; q: string; sort: GrnSort; page: number; size: number };
// The columns a header can sort by. Status is filtered, not sorted, because its words are not in a useful order.
const SORT_COLUMN: Record<string, string> = { date: "date_iso", outlet: "outlet", grn: "grn_no", item: "code", qty: "qty" };

/** One page of rows, and how many there are in all. Returns null when the table is not there. */
export async function readGrnPage(p: GrnQuery): Promise<{ rows: GrnRow[]; total: number } | null> {
  if (!supabase || gone()) return null;
  let q = supabase.from("grn_check").select(GRN_COLUMNS, { count: "exact" }).in("outlet_key", HQ_KEYS);
  if (p.from) q = q.gte("date_iso", p.from);
  if (p.to) q = q.lte("date_iso", p.to);
  if (p.outlet) q = q.eq("outlet_key", p.outlet);
  if (p.status !== "all") q = q.eq("status", p.status);
  // Characters that mean something in a filter are dropped from the search, so typing them cannot break the request.
  const s = p.q.replace(/[,()%*\\]/g, " ").trim();
  if (s) q = q.or(`code.ilike.%${s}%,descr.ilike.%${s}%,grn_no.ilike.%${s}%`);
  const col = p.sort ? SORT_COLUMN[p.sort.key] : undefined;
  q = col ? q.order(col, { ascending: p.sort!.dir === "asc" }) : q.order("date_iso", { ascending: false }).order("outlet", { ascending: true });
  q = q.order("grn_no", { ascending: true }).order("id", { ascending: true });
  const from = (p.page - 1) * p.size;
  const { data, error, count } = await withRetry(async () => await q.range(from, from + p.size - 1), { failed: (r) => !!r.error });
  if (error) {
    note(error);
    if (gone()) return null;
    throw error;
  }
  tableState = "yes";
  return { rows: (data ?? []) as unknown as GrnRow[], total: count ?? 0 };
}

/** The counts for each outlet and day in the dates, for the charts. Returns null when the table is not there. `onProgress` hears how many rows have
 *  arrived out of how many there are, so a person can be shown how far it is. */
export async function readGrnDaily(from: string, to: string, onProgress?: (done: number, total: number) => void): Promise<DailyRoll[] | null> {
  if (!supabase || gone()) return null;
  const out: DailyRoll[] = [];
  let total = 0;
  for (let start = 0; ; start += PAGE) {
    // The number of rows is asked for once, with the first page.
    let q = supabase.from("grn_check_daily").select("*", { count: start === 0 ? "exact" : undefined });
    if (from) q = q.gte("date_iso", from);
    if (to) q = q.lte("date_iso", to);
    const { data, error, count } = await withRetry(async () => await q.order("date_iso").order("outlet_key").range(start, start + PAGE - 1), { failed: (r) => !!r.error });
    if (error) {
      note(error);
      if (gone()) return null;
      throw error;
    }
    if (start === 0) total = count ?? 0;
    out.push(...((data ?? []) as unknown as DailyRoll[]));
    onProgress?.(out.length, Math.max(total, out.length));
    if ((data?.length ?? 0) < PAGE) break;
  }
  tableState = "yes";
  return out.filter((r) => HQ.isHqKey(r.outlet_key));
}

/** Every date on which an outlet (or any outlet, with no key) had a GRN, whatever the dates asked for. The date picker shades them. Null when the table is not there. */
export async function readGrnDates(outlet: string): Promise<Set<string> | null> {
  if (!supabase || gone()) return null;
  const dates = new Set<string>();
  for (let start = 0; ; start += PAGE) {
    // Only days with an uploaded GRN. A day whose only rows are receipts in the movement (grns = 0) is not a delivery day.
    let q = supabase.from("grn_check_daily").select("date_iso").gt("grns", 0);
    q = outlet ? q.eq("outlet_key", outlet) : q.in("outlet_key", HQ_KEYS);
    const { data, error } = await withRetry(async () => await q.order("date_iso").order("outlet_key").range(start, start + PAGE - 1), { failed: (r) => !!r.error });
    if (error) {
      note(error);
      if (gone()) return null;
      throw error;
    }
    (data ?? []).forEach((r) => dates.add((r as { date_iso: string }).date_iso));
    if ((data?.length ?? 0) < PAGE) break;
  }
  return dates;
}

/** How many GRNs were uploaded for each outlet and day, by "OUTLETKEY|yyyy-mm-dd", over every saved day. Null when the table is not there. */
export async function readGrnDayCounts(): Promise<Map<string, number> | null> {
  if (!supabase || gone()) return null;
  const days = new Map<string, number>();
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await withRetry(
      async () => await supabase!.from("grn_check_daily").select("outlet_key,date_iso,grns").in("outlet_key", HQ_KEYS).order("date_iso").order("outlet_key").range(start, start + PAGE - 1),
      { failed: (r) => !!r.error },
    );
    if (error) {
      note(error);
      if (gone()) return null;
      throw error;
    }
    (data ?? []).forEach((r) => {
      const x = r as { outlet_key: string; date_iso: string; grns: number };
      if (x.grns > 0) days.set(grnDayKey(x.outlet_key, x.date_iso), x.grns);
    });
    if ((data?.length ?? 0) < PAGE) break;
  }
  return days;
}

/** How many rows the table holds, or null when it is not there. Used to tell an empty table from a table that was never filled. */
export async function countGrnChecks(): Promise<number | null> {
  if (!supabase || gone()) return null;
  const { count, error } = await supabase.from("grn_check").select("id", { count: "exact", head: true });
  if (error) {
    note(error);
    return null;
  }
  tableState = "yes";
  return count ?? 0;
}

/** Fills the table from the saved days that have a GRN, a few at a time (each full day is heavy). One-time, and safe to run again. */
export async function rebuildGrnChecks(onProgress?: (done: number, total: number) => void): Promise<{ days: number; rows: number }> {
  if (!supabase) throw new Error("Supabase is not connected");
  // The ids of the days that carry a GRN come from a view, so only those days are read in full.
  const ids: string[] = [];
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await withRetry(async () => await supabase!.from("grn_day_ids").select("id").order("id").range(start, start + PAGE - 1), { failed: (r) => !!r.error });
    if (error) throw note(error);
    ids.push(...(data ?? []).map((r) => (r as { id: string }).id));
    if ((data?.length ?? 0) < PAGE) break;
  }
  const CHUNK = 40;
  let rows = 0;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const { data, error } = await withRetry(async () => await supabase!.from("datasets_light").select("id,data").in("id", part), { failed: (r) => !!r.error });
    if (error) throw error;
    const days = ((data ?? []) as unknown as { id: string; data: Day }[]).filter((r) => r.data && HQ.isHqKey(r.data.ok));
    const built = days.flatMap((r) => grnCheckRows(r.id, r.data));
    const del = await supabase.from("grn_check").delete().in("day_id", part);
    if (del.error) throw note(del.error);
    await insertRows(built);
    rows += built.length;
    onProgress?.(Math.min(i + CHUNK, ids.length), ids.length);
  }
  tableState = "yes";
  return { days: ids.length, rows };
}
