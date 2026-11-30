// Matches a store name written in a Grab, Shopee or App export to an outlet (its GRN name).
// Ported from the P&L dashboard (src/data/sourceOutletMapping.ts). The rule is deliberately strict: a store resolves only when the
// platform's own column in Outlet Mapping.xlsx lists that exact name (case and spaces ignored). Nothing is fuzzy-matched, and a name
// that is not listed is held out of the totals and reported, never guessed.
import { OUTLET_ALIASES, OUTLET_EXCLUDED } from "./outlet-directory-data";

export type MappedPlatform = "Grab" | "Shopee" | "Apps";
export type AliasSource = "grab" | "shopee" | "app";
export type AliasRow = { grn: string; source: AliasSource; alias: string };
export type ExcludedRow = { source: AliasSource; alias: string };

export type SourceOutletResolution = { status: "mapped"; grnName: string } | { status: "blank" | "excluded" | "unmapped" | "ambiguous"; reason: string };
export type OutletResolver = (platform: MappedPlatform, storeName: string | null | undefined) => SourceOutletResolution;

const SOURCE_OF: Record<MappedPlatform, AliasSource> = { Grab: "grab", Shopee: "shopee", Apps: "app" };
const COLUMN_LABEL: Record<MappedPlatform, string> = { Grab: "GRAB", Shopee: "Shopee", Apps: "APP" };

/** Case and whitespace only: the mapping file and the exports disagree on "US PIZZA" and "US Pizza" and on trailing spaces, never on the words.
 *  Punctuation is kept, so "US Pizza- Banting" and "US Pizza - Banting" are different strings and only the mapping file says whether both are ours. */
export const mappingKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

export function buildOutletResolver(aliases: AliasRow[], excluded: ExcludedRow[]): OutletResolver {
  const mapped = new Map<AliasSource, Map<string, string[]>>();
  const skip = new Map<AliasSource, Set<string>>();
  for (const a of aliases) {
    const m = mapped.get(a.source) ?? new Map<string, string[]>();
    const k = mappingKey(a.alias);
    m.set(k, [...(m.get(k) ?? []), a.grn]);
    mapped.set(a.source, m);
  }
  for (const e of excluded) {
    const s = skip.get(e.source) ?? new Set<string>();
    s.add(mappingKey(e.alias));
    skip.set(e.source, s);
  }
  return (platform, storeName) => {
    const label = COLUMN_LABEL[platform];
    if (!storeName || !storeName.trim()) return { status: "blank", reason: "No store name on this row" };
    const key = mappingKey(storeName);
    const src = SOURCE_OF[platform];
    // The same GRN listed twice for one name is not a conflict, two different GRNs are.
    const grns = [...new Set(mapped.get(src)?.get(key) ?? [])];
    const isExcluded = skip.get(src)?.has(key) ?? false;
    if (grns.length > 1 || (grns.length === 1 && isExcluded)) return { status: "ambiguous", reason: `"${storeName}" appears more than once in the ${label} mapping column` };
    if (isExcluded) return { status: "excluded", reason: `"${storeName}" is listed as excluded in the ${label} mapping column` };
    if (!grns.length) return { status: "unmapped", reason: `"${storeName}" has no GRN pairing in the ${label} mapping column` };
    return { status: "mapped", grnName: grns[0] };
  };
}

/** The resolver built from the 46 outlets of Outlet Mapping.xlsx. */
export const defaultOutletResolver: OutletResolver = buildOutletResolver(OUTLET_ALIASES, OUTLET_EXCLUDED);
