// For each HQ outlet: has it counted stock in the dates chosen? Every one of the 46 is listed, so an outlet that has not uploaded a count
// shows as "No stock count" instead of being missing from the page. It imports nothing, so it can be tested on its own.

export type CoverageStatus = "counted" | "no-count" | "waiting";
export type CoverageRow = { name: string; area: string; region: string; days: number; counted: number; lastCount: string; status: CoverageStatus };

const keyOf = (s: string) =>
  s
    .toUpperCase()
    .replace(/\[RM\]|US PIZZA|\(RM\)/g, "")
    .replace(/[^A-Z0-9]/g, "");

/**
 * `rows` is one entry for each outlet and day that has a file (`counted`: a stock count was loaded for it).
 * `inSpan` says which days are inside the dates chosen. `waiting` names the outlets whose files come from another system and are
 * uploaded later: they show as "waiting for upload" until a stock count of theirs is in.
 */
export function coverageOf(
  outlets: { name: string; area: string; region: string }[],
  rows: { ok: string; iso: string; counted: boolean }[],
  opts: { inSpan: (iso: string) => boolean; waiting: string[] },
): CoverageRow[] {
  const byOutlet = new Map<string, { ok: string; iso: string; counted: boolean }[]>();
  for (const r of rows) byOutlet.set(r.ok, [...(byOutlet.get(r.ok) ?? []), r]);
  const waiting = new Set(opts.waiting.map(keyOf));
  return outlets.map((o) => {
    const k = keyOf(o.name);
    const mine = byOutlet.get(k) ?? [];
    const inside = mine.filter((r) => r.iso && opts.inSpan(r.iso));
    const counted = inside.filter((r) => r.counted).length;
    const lastCount = mine.filter((r) => r.counted && r.iso).reduce((m, r) => (r.iso > m ? r.iso : m), "");
    const status: CoverageStatus = counted > 0 ? "counted" : waiting.has(k) && !lastCount ? "waiting" : "no-count"; // waiting: its stock files come from another system and none has been uploaded yet
    return { name: o.name, area: o.area, region: o.region, days: inside.length, counted, lastCount, status };
  });
}
