// Joins the many spellings of one menu item into one name. The Zeoniq receipts carry the same dish under several names and SKUs
// ("US Favourite (Beef) Pizza (Large - 13")", "US Favourite (Beef) (Large )", "US Favourite Beef Pizza (Large)"), and the item pages show one row
// for each dish. The rules were worked out in Gate 0 of ITEM_SALES_PLAN_TECHNICAL.md (section 8) by comparing the receipts with item-sales.json:
// with them 594 of the 639 items of that file agree on net sales and units within 0.5 percent.
//
// A receipt name is resolved against the catalog names (the 639 menu names, later the `item_catalog` table):
//   1. excluded: packaging and the crust option lines are not items (the old file left them out too);
//   2. exact: the receipt name is a catalog name;
//   3. alias: a written pair in ITEM_ALIASES;
//   4. rule: both names give the same key (see canonicalKey), and one catalog name is left after dropping the odd spellings;
//   5. none: not a menu item (tumblers, delivery fee, ...). The caller lists it, it is never guessed.
// It imports nothing, so it can be tested on its own.

/** Lines that are not menu items: packaging in every spelling, and the RM 0 crust choices ("Original Hand-Tossed (P)", "(Regular)", ...). */
export const EXCLUDED_ITEM = /packag|take ?away box|^original hand-?tossed/i;

/** Spellings that no rule can join, written one by one. Receipt name -> catalog name. */
export const ITEM_ALIASES: Record<string, string> = {
  "Cheeseboat Pizza (Regular)": "Cheese Boat Pizza (Regular)",
  "Marshall's Original Burger (Beef)": "Marshalls Original Burger (Beef)",
  "Marshall's Original Burger (Chicken)": "Marshalls Original Burger (Chicken)",
};

const SIZE: Record<string, string> = { p: "personal", r: "regular", l: "large" };

/**
 * The key two spellings of one item share: lower case, size taken out ("(Large - 13")", "(Large )", "Large", "(L)" all give "large"),
 * the word "pizza" and the brackets taken out, "(best seller...)" notes dropped, "7 Up" = "7Up", "Extra Topping (L) - X" = "Extra Topping - X (Large)".
 * The "KJ" and "NP" prefixes: KJ is a separate set of items in the catalog and stays in the key; NP is dropped.
 */
export function canonicalKey(raw: string): string {
  let s = String(raw ?? "").toLowerCase().replace(/&amp;/g, "&").replace(/_x[0-9a-f]{4}_/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/\(best seller[^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^extra ?topping \((p|r|l)\)\s*-\s*(.+)$/, (_m, z: string, x: string) => `extra topping - ${x} (${SIZE[z]})`);
  s = s.replace(/^extratopping /, "extra topping ");
  s = s.replace(/7\s*up/g, "7up").replace(/[（]/g, "(").replace(/[）]/g, ")").replace(/[“”]/g, '"').replace(/\s+/g, " ");
  let kj = "";
  if (/^kj\s/.test(s)) { kj = "kj "; s = s.replace(/^kj\s+/, ""); }
  s = s.replace(/^np[\s-]+/, "");
  let size = "";
  s = s.replace(/\(?\s*(personal|regular|large)\b[^)]*\)?/, (_m, z: string) => { size = z; return " "; });
  if (!size) {
    const m = s.match(/\((p|r|l)\)\s*$/);
    if (m) { size = SIZE[m[1]]; s = s.replace(/\((p|r|l)\)\s*$/, " "); }
  }
  s = s.replace(/\bpizza\b/g, " ").replace(/(\d)\s*pcs/g, "$1pcs").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
  return `${kj}${s}|${size}`;
}

// Catalog names that are an odd spelling of a plainer one ("(Regular - 9”)", "Regular 9"", full-width brackets). When two catalog names share a key,
// a receipt name that is none of them goes to the plain one.
const ODD = /[（”]|\d\s*"|-\s*\d+"|_x[0-9a-fA-F]{4}_/;

export type ItemMatch = { name: string | null; how: "excluded" | "exact" | "alias" | "rule" | "none" };

/** Builds the resolver for a list of catalog names. */
export function buildItemResolver(catalogNames: string[]): (raw: string) => ItemMatch {
  const names = new Set(catalogNames);
  const byKey = new Map<string, string[]>();
  for (const n of catalogNames) {
    const k = canonicalKey(n);
    const l = byKey.get(k);
    if (l) l.push(n); else byKey.set(k, [n]);
  }
  const cache = new Map<string, ItemMatch>();
  return (raw: string): ItemMatch => {
    const hit = cache.get(raw);
    if (hit) return hit;
    const text = String(raw ?? "").trim();
    let r: ItemMatch;
    if (EXCLUDED_ITEM.test(text)) r = { name: null, how: "excluded" };
    else if (names.has(text)) r = { name: text, how: "exact" };
    else if (ITEM_ALIASES[text] && names.has(ITEM_ALIASES[text])) r = { name: ITEM_ALIASES[text], how: "alias" };
    else {
      const l = byKey.get(canonicalKey(text));
      const plain = l && (l.length === 1 ? l : l.filter((x) => !ODD.test(x)));
      r = plain && plain.length === 1 ? { name: plain[0], how: "rule" } : { name: null, how: "none" };
    }
    cache.set(raw, r);
    return r;
  };
}
