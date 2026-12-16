// The rules of the browser copy of the short days (day_slim), kept apart from the browser storage so they can be tested on their own (tests/slim-cache.test.ts).
// The copy is only a shortcut: it is trusted only when it can be shown to hold exactly the days the index lists, with every day that changed since it was
// made brought up to date. Anything else and the caller reads the short days from Supabase as if there were no copy.

/** One short day as kept in the browser: its id, its data and the updated_at it had in day_slim. */
export type CachedDay<D> = { id: string; data: D; u: string };

/** How far back from the newest updated_at in the copy the changed days are asked for. A save that began before another one finished can end with an older
 *  updated_at, so asking from the newest value exactly could miss it. A day read twice is harmless. */
export const SAFETY_MS = 10 * 60 * 1000;

/** The updated_at to ask from: the newest in the copy, minus the safety margin. Null when the copy is empty (read everything). */
export function sinceOf(cached: ReadonlyMap<string, { u: string }>): string | null {
  let max = 0;
  cached.forEach((v) => {
    const t = Date.parse(v.u);
    if (Number.isFinite(t) && t > max) max = t;
  });
  return max ? new Date(max - SAFETY_MS).toISOString() : null;
}

/**
 * The copy brought up to date: the changed days replace the cached ones (a changed day with an older or equal updated_at than the cached one is ignored),
 * and a cached day the index no longer lists (it was deleted) is dropped. `missing` are the days the index lists that the result does not hold; when it is
 * not empty the copy cannot be trusted and the caller reads those days (or all of them) from Supabase.
 */
export function mergeCached<D>(cached: ReadonlyMap<string, CachedDay<D>>, changed: readonly CachedDay<D>[], indexIds: ReadonlySet<string>): { rows: Map<string, CachedDay<D>>; missing: string[]; dropped: string[] } {
  const rows = new Map(cached);
  for (const c of changed) {
    const had = rows.get(c.id);
    if (!had || Date.parse(c.u) >= Date.parse(had.u)) rows.set(c.id, c);
  }
  const dropped: string[] = [];
  for (const id of [...rows.keys()]) {
    if (!indexIds.has(id)) {
      rows.delete(id);
      dropped.push(id);
    }
  }
  const missing = [...indexIds].filter((id) => !rows.has(id));
  return { rows, missing, dropped };
}
