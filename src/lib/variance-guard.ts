// A single item on a single day that is RM 1,000 or more away from what the system expects is almost always a mistake in the count or in the
// unit (for example 226 typed for 0.226), not stock that really went missing. The Food variance page leaves these lines out of its totals by
// default and shows them apart, so one typing error does not become a shortage of thousands. It imports nothing, so it can be tested on its own.

export const EXTREME_RM = 1000;
export const isExtreme = (varrm: number, capRm: number = EXTREME_RM) => Math.abs(varrm) >= capRm;

export type ExtremeLine = { outlet: string; ok: string; item: string; code: string; iso: string; rm: number };
export type ExtremeTally = { lines: number; short: number; over: number; net: number; top: ExtremeLine[]; all: ExtremeLine[] };
const KEEP = 5;

export const emptyExtreme = (): ExtremeTally => ({ lines: 0, short: 0, over: 0, net: 0, top: [], all: [] });

/** Adds one extreme line to the tally. `short` and `over` are both positive amounts; `net` is over less short. */
export function addExtreme(t: ExtremeTally, l: ExtremeLine): void {
  t.lines++;
  if (l.rm < 0) t.short -= l.rm;
  else t.over += l.rm;
  t.net += l.rm;
  t.all.push(l); // every line, for the chart that drills into them
  t.top.push(l);
  t.top.sort((a, b) => Math.abs(b.rm) - Math.abs(a.rm));
  if (t.top.length > KEEP) t.top.length = KEEP;
}
