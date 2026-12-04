// Which stores in an uploaded file are one of the 46 HQ outlets. The stock files (Codemax) list every storage the company has,
// and that includes places that are not US Pizza outlets, so each name is checked here before it is kept. It imports nothing, so it
// can be tested on its own (tests/outlet-scope.test.ts). The list of HQ outlets is given to buildScope; see lib/hq-outlets.ts.

/** The same clean-up the app uses for an outlet key: upper case, "US PIZZA" and "[RM]" and "(RM)" removed, then letters and digits only. */
export const normName = (s: unknown) =>
  String(s ?? "")
    .toUpperCase()
    .replace(/\[RM\]|US PIZZA|\(RM\)/g, "")
    .replace(/[^A-Z0-9]/g, "");

export type ScopeReason = "blank" | "other-brand" | "testing" | "not-hq";
export type ScopeCheck = { ok: true; key: string; name: string } | { ok: false; reason: ScopeReason };

// MFM is Manhattan Fish Market, a different brand that shares the Codemax system. Its storages are never US Pizza outlets,
// even when the place has a US Pizza outlet too (MFM Kota Damansara and Kota Damansara are two businesses).
const OTHER_BRAND = /(^|[^A-Za-z])MFM([^A-Za-z]|$)/i;
const TESTING = /\btest(ing)?\b/i;

/**
 * `aliases` maps another spelling of an HQ outlet's storage name to the HQ name (the files of one outlet have come with two names, for
 * example "Kuching Viva City" and "Vivacity Kuching"). A name in it is saved under the HQ outlet's own key, so the days join.
 */
export function buildScope(hqNames: string[], aliases: Record<string, string> = {}) {
  const byKey = new Map(hqNames.map((n) => [normName(n), n]));
  const aliasKey = new Map(Object.entries(aliases).flatMap(([from, to]) => (byKey.has(normName(to)) ? [[normName(from), normName(to)] as [string, string]] : [])));
  return {
    /** Is this storage or branch name an HQ outlet? When it is, `key` is the outlet key the app saves the day under. */
    check(raw: unknown): ScopeCheck {
      const text = String(raw ?? "").trim();
      if (!text) return { ok: false, reason: "blank" };
      if (OTHER_BRAND.test(text)) return { ok: false, reason: "other-brand" };
      if (TESTING.test(text)) return { ok: false, reason: "testing" };
      const key = aliasKey.get(normName(text)) ?? normName(text);
      const name = byKey.get(key);
      return name ? { ok: true, key, name } : { ok: false, reason: "not-hq" };
    },
    /** Is a saved outlet key one of the HQ outlets? */
    isHqKey: (key: string) => byKey.has(key),
    hqCount: byKey.size,
  };
}

/** A plain sentence for a name that was left out. */
export function reasonText(r: ScopeReason): string {
  switch (r) {
    case "other-brand":
      return "Manhattan Fish Market (MFM), not a US Pizza outlet";
    case "testing":
      return "a test storage, not an outlet";
    case "blank":
      return "no outlet name";
    default:
      return "not one of the 46 HQ outlets";
  }
}
