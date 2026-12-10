// Other spellings of an HQ outlet's storage name, confirmed to be the same outlet. The files of one outlet have come under two names (for
// example "Kuching Viva City" and "Vivacity Kuching"), so a day under either name is saved under the HQ outlet and the days join.
// It imports nothing, so calc.ts, the parsers and the outlet scope can all use it.

export const OUTLET_ALIASES: Record<string, string> = {
  "Kuching Viva City": "Vivacity Kuching",
  "Lucernce Square, Penang": "Lucernce Square",
  Austin: "Mount Austin",
  Rawang: "Anggun City",
};

const clean = (s: unknown) =>
  String(s ?? "")
    .toUpperCase()
    .replace(/\[RM\]|US PIZZA|\(RM\)/g, "")
    .replace(/[^A-Z0-9]/g, "");

const TARGET = new Map(Object.entries(OUTLET_ALIASES).map(([from, to]) => [clean(from), to]));

/** The HQ outlet's name when `raw` is one of the other spellings, otherwise null. */
export const aliasTarget = (raw: unknown): string | null => TARGET.get(clean(raw)) ?? null;
/** The outlet key of `raw`, with the other spellings turned into the HQ outlet's key. */
export const keyOfName = (raw: unknown): string => {
  const t = aliasTarget(raw);
  return clean(t ?? raw);
};
