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

export function ingestPlatform(store: Store, p: PlatformParse): string[] {
  const slot = SLOT[p.platform];
  const fresh = new Set<string>();
  const outlets = new Set<string>();
  const keys: string[] = [];
  for (const d of p.daily) {
    const date = ddmmyyyy(d.date);
    const key = norm(d.outlet) + "|" + date;
    const day = ensure(store, key, d.outlet, date);
    (day.platforms = day.platforms || {})[slot] = { records: d.records, amounts: d.amounts };
    // The older single figure per channel stays in step, so the pages that read it keep working.
    if ((slot === "grab" || slot === "shopee" || slot === "panda") && d.amounts.netSales !== null) (day.channels = day.channels || {})[slot] = Number(d.amounts.netSales);
    fresh.add(key);
    outlets.add(norm(d.outlet));
    keys.push(key);
  }
  for (const [key, day] of Object.entries(store)) {
    if (fresh.has(key) || !day.platforms?.[slot] || !outlets.has(day.ok) || monthOf(day.date) !== p.month) continue;
    delete day.platforms[slot];
    if (day.channels && (slot === "grab" || slot === "shopee" || slot === "panda")) delete day.channels[slot];
    keys.push(key);
  }
  return keys;
}
