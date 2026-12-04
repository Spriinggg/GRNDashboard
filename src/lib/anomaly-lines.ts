import { toIsoDate } from "@/lib/calc";
import { detectAnomalies } from "@/lib/anomaly-detect";
import type { Anomaly, CountLine } from "@/lib/anomaly-detect";
import type { Store } from "@/lib/types";

/** Every counted item of every loaded day, as one line each. Only the 46 HQ outlets are in the store, so only they are here. */
export function countLinesOf(store: Store): CountLine[] {
  const out: CountLine[] = [];
  for (const d of Object.values(store)) {
    if (!d.items?.length || d.sample) continue;
    const iso = toIsoDate(d.date);
    if (!iso) continue;
    for (const it of d.items) out.push({ outlet: d.outlet, ok: d.ok, item: it.name, code: it.code, uom: it.uom, iso, sys: it.sys, phys: it.phys, varq: it.varq, rm: it.varrm });
  }
  return out;
}

/** The key that tells one counted item of one outlet on one day from another. */
export const anomalyKey = (l: { ok: string; code: string; iso: string }) => `${l.ok}|${l.code}|${l.iso}`;

/** The counts that look like mistakes among the loaded days. They are marked, never removed. */
export function anomaliesOf(store: Store): Anomaly[] {
  return detectAnomalies(countLinesOf(store));
}
