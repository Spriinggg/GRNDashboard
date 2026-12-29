// Reads and saves the follow-ups of flagged counts in Supabase (supabase/migrations/20261229054240_create_anomaly_cases.sql).
// The app may only read the two tables. A save goes through save_anomaly_case(), which takes the person and the time from the session.
import { casesOf } from "@/lib/anomaly-cases";
import type { AnomalyCase, CaseDraft, CaseEventRow, CaseRow } from "@/lib/anomaly-cases";
import type { Anomaly } from "@/lib/anomaly-detect";
import { withRetry } from "@/lib/retry";
import { supabase } from "@/lib/supabase";

const PAGE = 1000; // Supabase answers at most 1000 rows to one request

async function readAll<T>(table: string, columns: string, only?: { column: string; value: string }): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await withRetry(
      async () => {
        const q = supabase!.from(table).select(columns);
        return await (only ? q.eq(only.column, only.value) : q).order("id", { ascending: true }).range(from, from + PAGE - 1);
      },
      { failed: (r) => !!r.error },
    );
    if (error) throw error;
    out.push(...((data ?? []) as unknown as T[]));
    if ((data ?? []).length < PAGE) return out;
  }
}

/** Every follow-up with its history, or only the one of `id`, by anomalyKey. Throws when it cannot be read. */
export async function readCases(id?: string): Promise<Record<string, AnomalyCase>> {
  const [rows, events] = await Promise.all([
    readAll<CaseRow>("anomaly_cases", "id, status, cause, note, about, updated_at, updated_by_name", id ? { column: "id", value: id } : undefined),
    readAll<CaseEventRow>("anomaly_case_events", "id, case_id, from_status, status, cause, note, saved_at, saved_by_name", id ? { column: "case_id", value: id } : undefined),
  ]);
  return casesOf(rows, events);
}

/** Saves one follow-up. Not tried again on its own: a save that did arrive would be in the history twice. */
export async function saveCase(about: Anomaly, draft: CaseDraft): Promise<void> {
  const { error } = await supabase!.rpc("save_anomaly_case", { p_about: about, p_status: draft.status, p_cause: draft.cause, p_note: draft.note });
  if (error) throw error;
}
