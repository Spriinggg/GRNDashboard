// Puts the figures of a Grab or Shopee file into the store, one outlet and day at a time. Like the other ingest functions it changes
// the draft store and returns the keys it touched. Uploading the same file again gives the same result, and a corrected file for the
// same month replaces the old one: a day the new file no longer has loses that platform's figures.
import { norm } from "./calc";
import { ensure } from "./parse";
import type { PlatformParse } from "./platform-import";
import type { Store } from "./types";

const SLOT = { Grab: "grab", Shopee: "shopee", Apps: "apps", FoodPanda: "panda" } as const;
// The date format the store uses is DD/MM/YYYY.
const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const monthOf = (ddmm: string) => `${ddmm.slice(6, 10)}-${ddmm.slice(3, 5)}`;

// FoodPanda comes in two files that complete each other. The financial document has the money (tax, platform fees, adjustments, the invoice
// payout) but no time. The order export has the time of every order but leaves those fees unknown. So they are merged, not replaced:
// the financial document's money is kept, the order export's hours are added. A slice saved before the format was kept counts as the
// financial document when it states a tax, which the order export never does.
type Slice = NonNullable<NonNullable<Store[string]["platforms"]>["panda"]>;
const isStatement = (s: Slice) => s.source === "statement" || (s.source === undefined && s.amounts.tax != null);

export function ingestPlatform(store: Store, p: PlatformParse): string[] {
  const slot = SLOT[p.platform];
  const fresh = new Set<string>();
  const outlets = new Set<string>();
  const keys: string[] = [];
  for (const d of p.daily) {
    const date = ddmmyyyy(d.date);
    const key = norm(d.outlet) + "|" + date;
    const day = ensure(store, key, d.outlet, date);
    const platforms = (day.platforms = day.platforms || {});
    const prev = platforms[slot];
    let next: Slice = { records: d.records, amounts: d.amounts, ...(d.hours ? { hours: d.hours } : {}), ...(slot === "panda" && p.source ? { source: p.source } : {}) };
    if (slot === "panda" && prev) {
      if (p.source === "orders" && isStatement(prev)) next = { ...prev, source: "statement", ...(d.hours ? { hours: d.hours } : {}) }; // keep the money, add the hours
      else if (p.source === "statement" && prev.hours && !next.hours) next = { ...next, hours: prev.hours }; // new money, keep the hours already there
    }
    platforms[slot] = next;
    // The older single figure per channel stays in step, so the pages that read it keep working.
    if ((slot === "grab" || slot === "shopee" || slot === "panda") && next.amounts.netSales != null) (day.channels = day.channels || {})[slot] = Number(next.amounts.netSales);
    fresh.add(key);
    outlets.add(norm(d.outlet));
    keys.push(key);
  }
  for (const [key, day] of Object.entries(store)) {
    const prev = day.platforms?.[slot];
    if (fresh.has(key) || !prev || !outlets.has(day.ok) || monthOf(day.date) !== p.month) continue;
    // A day the new file no longer has loses that platform's figures, unless it holds the other FoodPanda format: then only what this
    // format added goes (the hours of an order export), and the other format's money stays.
    if (slot === "panda" && (p.source === "statement") !== isStatement(prev)) {
      if (p.source === "orders" && prev.hours) {
        delete prev.hours;
        keys.push(key);
      }
      continue;
    }
    delete day.platforms![slot];
    if (day.channels && (slot === "grab" || slot === "shopee" || slot === "panda")) delete day.channels[slot];
    keys.push(key);
  }
  return keys;
}
