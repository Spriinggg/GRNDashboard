// The sales figures of the uploaded days, laid out the way the Sales pages ask for them: by outlet, by day, by channel.
// The Sales by channel, Sales by outlet and P&L pages were built on generated figures (overview-mock.ts and channel-mock.ts).
// Those modules ask this one first. A day that was uploaded gives its real figures; a day that was not gives nothing here.
// Days from the start of the data on are held. A month is a number that goes on counting over the years (see monthIndex in today.ts).
import { norm } from "@/lib/calc";
import { defaultOutletResolver } from "@/lib/outlet-directory";
import { allocateInvoices } from "@/lib/shopee-fees";
import type { InvoiceRow } from "@/lib/shopee-fees";
import { isoOfDay, monthIndex } from "@/lib/today";
import type { Store } from "@/lib/types";

export type RealChannel = "walkin" | "app" | "grab" | "shopee" | "panda";
/** One channel on one day. Money in ringgit. Fees are positive costs. A figure the file never stated is 0. */
export type RealCh = { gross: number; discount: number; net: number; sc: number; sst: number; commission: number; ads: number; service: number; gateway: number; adjust: number };
export type RealDay = Partial<Record<RealChannel, RealCh>>;

const empty = (): RealCh => ({ gross: 0, discount: 0, net: 0, sc: 0, sst: 0, commission: 0, ads: 0, service: 0, gateway: 0, adjust: 0 });
const num = (v: string | null | undefined) => (v == null ? 0 : Number(v) || 0);

// outlet key (norm of the name) -> month * 100 + day -> channels
let index = new Map<string, Map<number, RealDay>>();
// The same keys -> net sales of each hour 0 to 23 for each platform, from the files that name a time of day (Grab, Shopee, the App orders and the FoodPanda order export).
export type HourPlatform = "grab" | "shopee" | "app" | "panda";
export type DayHours = Partial<Record<HourPlatform, number[]>>;
let hoursIndex = new Map<string, Map<number, DayHours>>();
// Days that hold only the Shopee fees of an invoice and no sales at all: outlet key + "|" + month * 100 + day. They are real figures, but they
// must not read as a day with sales (a day that was uploaded).
let feeOnly = new Set<string>();
let version = 0;

/** Changes whenever the uploaded figures change, so a page can tell its remembered results are old. */
export const salesVersion = () => version;

const keyOf = (m: number, d: number) => m * 100 + d;

/**
 * Puts the Shopee commission and ads of the invoices on the days. Each invoice covers a half-month, so its fees are spread over the days of
 * that period (lib/shopee-fees.ts), and a day then carries the real fees instead of the estimate the order file gives. A half-month whose Shopee
 * sales were never uploaded still gets its fees: the day is added with the fees and no sales.
 */
function overlayShopeeInvoices(next: Map<string, Map<number, RealDay>>, invoices: InvoiceRow[], fresh: Set<string>) {
  // Shopee food price by day, from the days already read, for weighting the commission.
  const gross = new Map<string, Map<string, number>>();
  for (const [outlet, days] of next) {
    const g = new Map<string, number>();
    for (const [key, rec] of days) {
      const v = rec.shopee?.gross ?? 0;
      if (v > 0) g.set(isoOfDay(Math.floor(key / 100), key % 100), v);
    }
    gross.set(outlet, g);
  }
  const resolve = (store: string) => {
    const r = defaultOutletResolver("Shopee", store);
    return r.status === "mapped" ? { status: "mapped" as const, grnName: norm(r.grnName) } : r;
  };
  for (const [outlet, days] of allocateInvoices(invoices, resolve, gross)) {
    let target = next.get(outlet);
    if (!target) next.set(outlet, (target = new Map()));
    for (const [iso, fee] of days) {
      const [y, mm, dd] = iso.split("-").map(Number);
      const m = monthIndex(y, mm - 1);
      if (m < 0) continue; // before the data starts
      const key = keyOf(m, dd);
      let rec = target.get(key);
      if (!rec) {
        rec = {};
        fresh.add(`${outlet}|${key}`);
      }
      rec.shopee = { ...(rec.shopee ?? empty()), commission: fee.commission, ads: fee.ads };
      target.set(key, rec);
    }
  }
}

/** Rebuilds the figures from the store, and from the Shopee invoices when they are given. Returns the new version. */
export function setRealSales(store: Store, invoices: InvoiceRow[] = []): number {
  const next = new Map<string, Map<number, RealDay>>();
  const nextHours = new Map<string, Map<number, DayHours>>();
  for (const day of Object.values(store)) {
    const [dd, mm, yyyy] = day.date.split("/").map(Number);
    if (!yyyy || !mm || !dd) continue;
    const m = monthIndex(yyyy, mm - 1);
    if (m < 0) continue; // before the data starts
    // The hours of the Grab, Shopee and FoodPanda orders, kept for each platform.
    const dayHours: DayHours = {};
    for (const key of ["grab", "shopee", "apps", "panda"] as const) {
      const entries = Object.entries(day.platforms?.[key]?.hours ?? {});
      if (!entries.length) continue;
      const hrs = Array.from({ length: 24 }, () => 0);
      for (const [h, v] of entries) hrs[+h] += num(v.netSales);
      dayHours[key === "apps" ? "app" : key] = hrs;
    }
    if (Object.keys(dayHours).length) {
      const hk = norm(day.outlet);
      let hd = nextHours.get(hk);
      if (!hd) nextHours.set(hk, (hd = new Map()));
      hd.set(keyOf(m, dd), dayHours);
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
    days.set(keyOf(m, dd), rec);
  }
  const fresh = new Set<string>();
  if (invoices.length) overlayShopeeInvoices(next, invoices, fresh);
  index = next;
  feeOnly = fresh;
  hoursIndex = nextHours;
  return ++version;
}

/** Net sales of each hour (0 to 23) of one day from the Grab, Shopee and FoodPanda orders, or null when no file with order times was uploaded for it. */
export const realHours = (outlet: string, m: number, d: number): number[] | null => {
  const by = realHoursBy(outlet, m, d);
  if (!by) return null;
  const sum = Array.from({ length: 24 }, () => 0);
  // The App's own orders are left out so the Overview hours stay the delivery platforms only, as before.
  let any = false;
  for (const [k, arr] of Object.entries(by)) {
    if (k === "app") continue;
    any = true;
    arr?.forEach((v, h) => (sum[h] += v));
  }
  return any ? sum : null;
};

/** The same hours, kept apart for each platform (a platform with no order times that day is missing), or null when none has any. */
export const realHoursBy = (outlet: string, m: number, d: number): DayHours | null => hoursIndex.get(norm(outlet))?.get(keyOf(m, d)) ?? null;

/** True when any uploaded day holds hours, so a page knows the hour view can show real figures. */
export const hasRealHours = () => hoursIndex.size > 0;

/** True when any day of this outlet has uploaded sales. */
export const hasRealSales = (outlet: string) => index.has(norm(outlet));

/** The channels of one day of one outlet, or null when that day was not uploaded. */
export const realDay = (outlet: string, m: number, d: number): RealDay | null => index.get(norm(outlet))?.get(keyOf(m, d)) ?? null;

/** Net sales of all channels on one day, or null when that day was not uploaded. */
export function realDayTotal(outlet: string, m: number, d: number): number | null {
  const r = realDay(outlet, m, d);
  if (!r || feeOnly.has(`${norm(outlet)}|${keyOf(m, d)}`)) return null; // a day with only invoice fees is not a day with sales
  let t = 0;
  for (const c of Object.values(r)) t += c.net;
  return t;
}
