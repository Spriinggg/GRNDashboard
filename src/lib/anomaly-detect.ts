// Finds counts that look like data entry mistakes. Nothing is removed or changed: a flagged count stays in the data and in the totals, it is only
// marked so that it can be looked at. The rules are plain and each one tells why a count was flagged:
//   large     the count is RM 1,000 or more away from what the system expects, in one day;
//   ratio     the counted and the system quantity are 100 times apart (such as 226 keyed for 0.226) and it is worth at least RM 50;
//   reversal  a count of at least RM 200 that the opposite count of about the same size cancels within 14 days, for the same outlet and
//             item (the typing mistake went into the system as stock, and the next count took it out again).
// It imports nothing, so it can be tested on its own (tests/anomaly-detect.test.ts).

export type CountLine = { outlet: string; ok: string; item: string; code: string; uom: string; iso: string; sys: number; phys: number; varq: number; rm: number };
export type Reason = "large" | "ratio" | "reversal";
export type Anomaly = CountLine & { reasons: Reason[] };

export const LARGE_RM = 1000;
export const RATIO = 100;
export const RATIO_MIN_RM = 50;
export const REVERSAL_DAYS = 14;
export const REVERSAL_MIN_RM = 200;
export const REVERSAL_TOLERANCE = 0.02;

export const REASONS: Reason[] = ["large", "ratio", "reversal"];

export function reasonLabel(r: Reason): string {
  switch (r) {
    case "large":
      return "RM 1,000 or more in one day";
    case "ratio":
      return "Counted 100 times off the system";
    default:
      return "Undone by an opposite count soon after";
  }
}

/** A short name for a chart axis. */
export function reasonShort(r: Reason): string {
  return r === "large" ? "Large, RM 1,000+" : r === "ratio" ? "Quantity 100× off" : "Undone later";
}

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

export function detectAnomalies(lines: CountLine[]): Anomaly[] {
  const reasons = new Map<CountLine, Set<Reason>>();
  const add = (l: CountLine, r: Reason) => {
    const s = reasons.get(l) ?? new Set<Reason>();
    s.add(r);
    reasons.set(l, s);
  };

  for (const l of lines) {
    if (Math.abs(l.rm) >= LARGE_RM) add(l, "large");
    const hi = Math.max(Math.abs(l.sys), Math.abs(l.phys));
    const lo = Math.min(Math.abs(l.sys), Math.abs(l.phys));
    if (lo > 0 && hi / lo >= RATIO && Math.abs(l.rm) >= RATIO_MIN_RM) add(l, "ratio");
  }

  // Reversals: look at each outlet and item on its own, in date order.
  const groups = new Map<string, CountLine[]>();
  for (const l of lines) {
    if (Math.abs(l.rm) < REVERSAL_MIN_RM) continue;
    const k = `${l.ok}|${l.code}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  for (const g of groups.values()) {
    g.sort((a, b) => a.iso.localeCompare(b.iso));
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        if (dayNumber(g[j].iso) - dayNumber(g[i].iso) > REVERSAL_DAYS) break;
        const a = g[i].rm;
        const b = g[j].rm;
        if (a * b < 0 && Math.abs(Math.abs(a) - Math.abs(b)) <= REVERSAL_TOLERANCE * Math.max(Math.abs(a), Math.abs(b))) {
          add(g[i], "reversal");
          add(g[j], "reversal");
        }
      }
    }
  }

  return [...reasons.entries()]
    .map(([l, s]) => ({ ...l, reasons: REASONS.filter((r) => s.has(r)) }))
    .sort((a, b) => Math.abs(b.rm) - Math.abs(a.rm));
}
