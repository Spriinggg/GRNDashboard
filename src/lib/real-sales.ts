// The sales figures of the uploaded days, laid out the way the Sales pages ask for them: by outlet, by day, by channel.
// The Sales by channel, Sales by outlet and P&L pages were built on generated figures (overview-mock.ts and channel-mock.ts).
// Those modules ask this one first. A day that was uploaded gives its real figures; a day that was not gives nothing here.
// Only calendar year 2026 is held, because the mock period model (months 0 to 10) is built around that year.
import { norm } from "@/lib/calc";
import type { Store } from "@/lib/types";

export type RealChannel = "walkin" | "app" | "grab" | "shopee" | "panda";
/** One channel on one day. Money in ringgit. Fees are positive costs. A figure the file never stated is 0. */
export type RealCh = { gross: number; discount: number; net: number; sc: number; sst: number; commission: number; ads: number; service: number; gateway: number; adjust: number };
export type RealDay = Partial<Record<RealChannel, RealCh>>;

const YEAR = 2026;
const empty = (): RealCh => ({ gross: 0, discount: 0, net: 0, sc: 0, sst: 0, commission: 0, ads: 0, service: 0, gateway: 0, adjust: 0 });
const num = (v: string | null | undefined) => (v == null ? 0 : Number(v) || 0);

// outlet key (norm of the name) -> month * 100 + day -> channels
let index = new Map<string, Map<number, RealDay>>();
// The same keys -> net sales of each hour 0 to 23, from the files that name a time of day (Grab, Shopee and the FoodPanda order export).
let hoursIndex = new Map<string, Map<number, number[]>>();
let version = 0;

/** Changes whenever the uploaded figures change, so a page can tell its remembered results are old. */
export const salesVersion = () => version;

const keyOf = (m: number, d: number) => m * 100 + d;

/** Rebuilds the figures from the store. Returns the new version. */
export function setRealSales(store: Store): number {
  const next = new Map<string, Map<number, RealDay>>();
  const nextHours = new Map<string, Map<number, number[]>>();
  for (const day of Object.values(store)) {
    const [dd, mm, yyyy] = day.date.split("/").map(Number);
    if (yyyy !== YEAR || !mm || !dd) continue;
    // The hours of Grab, Shopee and FoodPanda orders, added together for the day.
    const hrs = Array.from({ length: 24 }, () => 0);
    let hasHours = false;
    for (const key of ["grab", "shopee", "panda"] as const) {
      for (const [h, v] of Object.entries(day.platforms?.[key]?.hours ?? {})) {
        hrs[+h] += num(v.netSales);
        hasHours = true;
      }
    }
    if (hasHours) {
      const hk = norm(day.outlet);
      let hd = nextHours.get(hk);
      if (!hd) nextHours.set(hk, (hd = new Map()));
      hd.set(keyOf(mm - 1, dd), hrs);
    }
    const rec: RealDay = {};
    const p = day.platforms;
    const ch = day.channels;
    const slice = (s: NonNullable<typeof p>[keyof NonNullable<typeof p>] | undefined): RealCh | null => {
      if (!s) return null;
      const a = s.amounts;
      return {
        gross: num(a.grossSales),
        discount: num(a.discount),
        net: num(a.netSales),
        sc: num(a.serviceCharge),
        sst: num(a.tax),
        commission: num(a.commission),
        ads: num(a.advertisingSpend),
        service: num(a.platformFees),
        gateway: num(a.paymentGatewayFee),
        adjust: num(a.adjustments),
      };
    };
    // The delivery platforms: the detailed figures when a Grab, Shopee or FoodPanda file was read, else the single figure of the older reader.
    for (const key of ["grab", "shopee", "apps", "panda"] as const) {
      const target: RealChannel = key === "apps" ? "app" : key;
      const full = slice(p?.[key]);
      if (full) rec[target] = full;
      else if (ch && (ch as Record<string, number | undefined>)[target]) {
        const net = (ch as Record<string, number>)[target];
        rec[target] = { ...empty(), gross: net, net };
      }
    }
    // POS: the sales of the day's Product Sales Listing.
    const pos = day.sales?.net ?? ch?.walkin;
    if (pos) rec.walkin = { ...empty(), gross: pos, net: pos };
    if (!Object.keys(rec).length) continue;
    const k = norm(day.outlet);
    let days = next.get(k);
    if (!days) next.set(k, (days = new Map()));
    days.set(keyOf(mm - 1, dd), rec);
  }
  index = next;
  hoursIndex = nextHours;
  return ++version;
}

/** Net sales of each hour (0 to 23) of one day from the Grab, Shopee and FoodPanda orders, or null when no file with order times was uploaded for it. */
export const realHours = (outlet: string, m: number, d: number): number[] | null => hoursIndex.get(norm(outlet))?.get(keyOf(m, d)) ?? null;

/** True when any day of this outlet has uploaded sales. */
export const hasRealSales = (outlet: string) => index.has(norm(outlet));

/** The channels of one day of one outlet, or null when that day was not uploaded. */
export const realDay = (outlet: string, m: number, d: number): RealDay | null => index.get(norm(outlet))?.get(keyOf(m, d)) ?? null;

/** Net sales of all channels on one day, or null when that day was not uploaded. */
export function realDayTotal(outlet: string, m: number, d: number): number | null {
  const r = realDay(outlet, m, d);
  if (!r) return null;
  let t = 0;
  for (const c of Object.values(r)) t += c.net;
  return t;
}
