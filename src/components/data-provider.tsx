"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import type { Checklist, CloudState, Day, DeleteRequest, Kind, Store } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { supabase } from "@/lib/supabase";
import { datesFor, firstKeyWithItems, toIsoDate } from "@/lib/calc";
import { NO_SPAN, type DateSpan } from "@/lib/date-span";
import { detect, ensure, ingestCountWorkbook, ingestMovement, ingestSales, notPostedText, rowsOf, takeNotPosted, takeSkipped } from "@/lib/parse";
import { anomaliesOf } from "@/lib/anomaly-lines";
import { HQ, HQ_KEYS } from "@/lib/hq-outlets";
import { withRetry } from "@/lib/retry";
import { daySummaryRow } from "@/lib/checks";
import { FAST_INDEX_ON, isSlim, isSlimPage } from "@/lib/tiers";
import { addDaysIso } from "@/lib/today";
import { readSlimCache, writeSlimCache } from "@/lib/slim-cache";
import { mergeCached, sinceOf } from "@/lib/slim-cache-plan";
import type { CachedDay } from "@/lib/slim-cache-plan";
import { SUMMARY_COLUMNS, isMissingTable } from "@/lib/day-summary";
import { clearGrnChecks, deleteGrnChecks, saveGrnChecks } from "@/lib/grn-check-db";
import type { SummaryRow } from "@/lib/day-summary";
import { ingestAppOrders, ingestChecklist, ingestGrn, parseGrnPdf } from "@/lib/parse-extra";
import { detectPlatform, parsePlatformSheets, readSheets } from "@/lib/platform-import";
import { ingestPlatform } from "@/lib/platform-ingest";
import { setRealSales } from "@/lib/real-sales";
import { useShopeeInvoices } from "@/hooks/use-shopee-invoices";
import { SAMPLE_ITEMS, SAMPLE_MV } from "@/lib/sample";
import { describeError, reportError, saveFailedDialog, uploadResultDialog } from "@/lib/notify";
import type { DialogItem } from "@/lib/notify";
import { buildReport } from "@/lib/upload-report";
import type { FileRead } from "@/lib/upload-report";

// Where a file is up to while it is read and saved, so the page can show it is working.
export type UploadProgress = { done: number; total: number; name: string; stage: "reading" | "saving" };
const UPLOAD_TOAST = "upload";
const KIND_LABEL: Record<string, string> = { stockcount: "Stock count", movement: "Stock movement", sales: "POS sales", apporders: "App orders", checklist: "Checklist" };
// A file bigger than this is refused before parsing. A single outlet-day export is well under a megabyte; a whole-network,
// multi-week dump can be tens of MB. The browser reads it on the main thread, so a very large file makes the tab stall for a
// few seconds while it parses — tolerable, but a hard ceiling keeps a runaway export from locking the tab for minutes.
const MAX_FILE_BYTES = 64 * 1024 * 1024;
// A file past this is still read, but it is big enough to stall the tab for a moment, so the user is told to expect a wait.
const BIG_FILE_BYTES = 12 * 1024 * 1024;
// The app starts with the latest week of days, the latest day of every outlet, and an index (id, outlet, date) of everything
// saved. Older days are fetched when a page asks for their dates, so opening the app does not pull every day ever uploaded.
const WINDOW_DAYS = 7;
// A few ids go in one request. More than this, one request asks for the whole range of dates instead, so the address never gets too long.
const CHUNK = 60;
// Supabase returns at most 1000 rows to one request, and says nothing when it cuts a longer answer short. So a list that can run past
// that is read page by page, in a fixed order, until a page comes back short.
const PAGE = 1000;
// Each page is tried again on its own, so one dropped request never sends the read back to page 0.
async function readAllPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, onRows?: (n: number) => void): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await withRetry(async () => await page(from, from + PAGE - 1), { failed: (r) => !!r.error });
    if (error) throw error;
    rows.push(...(data ?? []));
    onRows?.(data?.length ?? 0);
    if ((data?.length ?? 0) < PAGE) return rows;
  }
}
// The same read when the number of rows is already known: every page is asked for at once (a few at a time) instead of one after the other. A page
// that fails is tried again on its own. The pages come back in order, so the result is the same as readAllPages.
async function readPagesParallel<T>(total: number, page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, concurrency = 6): Promise<T[]> {
  const pages = Math.ceil(total / PAGE);
  const out: T[][] = new Array(pages);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= pages) return;
      const { data, error } = await withRetry(async () => await page(i * PAGE, (i + 1) * PAGE - 1), { failed: (r) => !!r.error });
      if (error) throw error;
      out[i] = data ?? [];
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, pages) }, worker));
  return out.flat();
}
type IndexRow = { id: string; outlet_key: string | null; date_iso: string | null; n_counts: string | null };
// The list of every saved day. It is read from day_summary (short rows, kept in step with datasets by the database), plus the rows without a date
// (the checklist row and any day saved before the date column existed), which day_summary does not hold. The two together must add up to the number
// of rows in datasets; if they do not, or anything fails, the list is read from datasets as before (slow, and near the 8 second limit on its deepest pages).
async function readIndex(): Promise<IndexRow[]> {
  if (FAST_INDEX_ON) {
    try {
      // The three small questions first (how many summary rows, the rows without a date, how many rows datasets holds), then every page of the summary at once.
      const [sumCount, rest, count] = await Promise.all([
        withRetry(async () => await supabase!.from("day_summary").select("id", { count: "exact", head: true }), { failed: (r) => !!r.error }),
        withRetry(async () => await supabase!.from("datasets").select("id,outlet_key,date_iso").is("date_iso", null), { failed: (r) => !!r.error }),
        withRetry(async () => await supabase!.from("datasets").select("id", { count: "exact", head: true }), { failed: (r) => !!r.error }),
      ]);
      if (sumCount.error) throw sumCount.error;
      if (rest.error) throw rest.error;
      if (count.error) throw count.error;
      const sum = await readPagesParallel<{ id: string; outlet_key: string; date_iso: string; n_counts: number }>(sumCount.count ?? 0, (a, b) => supabase!.from("day_summary").select("id,outlet_key,date_iso,n_counts").order("id").range(a, b));
      const rows: IndexRow[] = [...sum.map((r) => ({ ...r, n_counts: String(r.n_counts) })), ...(rest.data ?? []).map((r) => ({ ...r, n_counts: null }))];
      if (rows.length !== count.count) throw new Error(`the summary has ${rows.length} days but datasets has ${count.count}`);
      return rows;
    } catch (e) {
      console.warn("The fast list of days could not be used; reading it from datasets instead.", e);
    }
  }
  return readAllPages<IndexRow>((a, b) => supabase!.from("datasets").select("id,outlet_key,date_iso,n_counts:data->>nCounts").order("id").range(a, b));
}
// The full days (datasets_light) are heavy: a page of 1000 took 9 to 10 seconds and the next one timed out with an HTTP 500 (code 57014,
// the database cancels any statement that runs longer than about 8 seconds). So they are read in small pages, each one starting after the
// last id of the page before (an offset gets slower the deeper it goes). Most pages of 150 take under a second, but a page that holds a few
// very heavy days can still time out (each failure costs the full 8 seconds), so the read starts at 60 rows, a page that fails is asked again
// with half as many rows (down to one), and from then on no page is larger than that. Only the failing page is repeated, never the whole read.
const DAY_PAGE = 60;
// How many months are read at the same time. Each read is small and the 8 second limit counts every statement on its own, so a few at once
// is safe; more would only load the database harder.
const PARALLEL_MONTHS = 2;
// The short copy of a day (day_slim) is about 1 KB, so a month is a few requests of 1000 rows and a few months can be read at once.
const PARALLEL_SLIM = 8;
/** Splits a range of dates (YYYY-MM-DD) into calendar months, oldest first. */
function monthParts(from: string, to: string): { from: string; to: string }[] {
  const parts: { from: string; to: string }[] = [];
  let cur = from;
  while (cur <= to) {
    const d = new Date(`${cur}T00:00:00Z`);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const end = last < to ? last : to;
    parts.push({ from: cur, to: end });
    const nextDay = new Date(`${end}T00:00:00Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    cur = nextDay.toISOString().slice(0, 10);
  }
  return parts;
}
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function readDayPages<T extends { id: string }>(page: (after: string | null, limit: number) => PromiseLike<{ data: T[] | null; error: unknown }>, onRows?: (n: number) => void): Promise<T[]> {
  const rows: T[] = [];
  let after: string | null = null;
  let size = DAY_PAGE;
  let cap = DAY_PAGE;
  for (;;) {
    const cursor: string | null = after;
    let got: T[] | null = null;
    for (let tries = 0; got === null; tries++) {
      let failure: unknown = null;
      try {
        const res: { data: T[] | null; error: unknown } = await page(cursor, size);
        if (res.error) failure = res.error;
        else got = res.data ?? [];
      } catch (e) {
        failure = e;
      }
      if (got === null) {
        if (tries >= 8) throw failure;
        size = Math.max(1, Math.floor(size / 2));
        cap = size;
        await pause(400);
      }
    }
    const asked = size;
    rows.push(...got);
    onRows?.(got.length);
    if (got.length < asked) return rows;
    after = got[got.length - 1].id;
    size = Math.min(cap, size * 2);
  }
}
const isoMinus = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};
const NAME_OF: Record<string, Kind> = { stockcount: "stockcount", movement: "movement", sales: "sales", apporders: "channels", checklist: "checklist" };

/** How far the first load of the saved days has got: reading the list of days, then fetching them, then done. */
export type LoadState = { stage: "index" | "days" | "done"; done: number; total: number };

type Ctx = {
  /** The real progress of loading the saved days from Supabase. */
  load: LoadState;
  /** Changes whenever the uploaded sales change. A page that remembers sales results keys on it. */
  salesVer: number;
  store: Store;
  curO: string | null;
  curD: string | null;
  cur: Day | null;
  setOutlet: (o: string) => void;
  setDate: (d: string) => void;
  grnDocs: string[];
  fileNames: Record<Kind, string[]>;
  cloud: CloudState;
  status: string;
  /** Set while files are being read and saved, otherwise null. */
  progress: UploadProgress | null;
  /** The first and last day saved in Supabase, whether or not the day is loaded yet. */
  bounds: { min: string; max: string } | null;
  /** Saved days that belong to names which are not one of the 46 HQ outlets (closed outlets, test storages). They are kept but not used. */
  hidden: { key: string; days: number }[];
  /** How many days each outlet has saved (by outlet key), counting days not loaded yet. */
  daysByOutlet: Record<string, number>;
  /** Loads the days inside a range that are saved but not loaded yet. Pages call this for the dates they show. */
  ensureRange: (span: DateSpan) => Promise<void>;
  /** Reads the short copy of every day (day_slim) for the pages that draw only sales. Resolves false when it could not, and the page then reads the full days. */
  ensureSlim: () => Promise<boolean>;
  /** Reads the latest week of full days, each outlet's latest day and its latest counted day (once). For a page that works on a range of dates and not on every day. */
  ensureLatest: () => Promise<void>;
  /** Reads every saved day of one outlet (by its key), once. For a card that adds up all the days of the outlet. */
  ensureOutlet: (ok: string) => Promise<void>;
  /** True while days are being fetched. */
  ranging: boolean;
  /** The short copy of every saved day that the Count & GRN page reads (day_summary). Only "ready" can be used in place of the full days. */
  daySummary: DaySummary;
  /** Reads the summary once (the page asks for it). Resolves when it is known whether the summary can be used. */
  ensureSummary: () => Promise<void>;
  handleFiles: (files: File[]) => Promise<void>;
  loadSample: () => void;
  clearAll: () => Promise<void>;
  openCode: string | null;
  setOpenCode: (c: string | null) => void;
  checklist: Checklist;
  /** Pending delete requests (admins see all, staff see their own). */
  requests: DeleteRequest[];
  deleteDay: (key: string) => Promise<void>;
  requestDelete: (key: string) => Promise<void>;
  rejectRequest: (id: string) => Promise<void>;
};

/** idle: not asked for yet. loading. ready: every saved day has a row, so it can replace the full days. incomplete: some days have no row (or a row
 * with no day), so the page keeps reading the full days. missing: the table has not been created. error: it could not be read. */
export type DaySummaryStatus = "idle" | "loading" | "ready" | "incomplete" | "missing" | "error";
export type DaySummary = { status: DaySummaryStatus; rows: SummaryRow[]; /** days without a row, plus rows without a day */ mismatch: number };

const DataCtx = createContext<Ctx | null>(null);
export const useData = () => {
  const c = useContext(DataCtx);
  if (!c) throw new Error("useData must be used inside DataProvider");
  return c;
};

const CL_ID = "__TREEAMS__";
const emptyNames = (): Record<Kind, string[]> => ({ sales: [], stockcount: [], movement: [], grn: [], checklist: [], channels: [] });

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [store, setStore] = useState<Store>({});
  const storeRef = useRef<Store>({});
  const [curO, setCurO] = useState<string | null>(null);
  const [curD, setCurD] = useState<string | null>(null);
  const [grnDocs, setGrnDocs] = useState<string[]>([]);
  const [fileNames, setFileNames] = useState<Record<Kind, string[]>>(emptyNames());
  const [cloud, setCloud] = useState<CloudState>(supabase ? "loading" : "off");
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const busy = useRef(false);
  // What is saved in Supabase, without the data: id to outlet key and day. Drives bounds, counts and which days to fetch.
  const indexRef = useRef<Map<string, { ok: string; iso: string }>>(new Map());
  const pending = useRef<Set<string>>(new Set());
  // The days every page may need at once: the latest week, each outlet's latest day and latest counted day. Set when the index is read.
  const latestPlan = useRef<{ inWindow: string[]; extras: string[] } | null>(null);
  const latestRun = useRef<Promise<void> | null>(null);
  // Opens once the index is known (or known to be unavailable). A page that asks for a range before that waits here.
  const gate = useRef<{ promise: Promise<void>; open: () => void } | null>(null);
  if (!gate.current) {
    let open: () => void = () => {};
    const promise = new Promise<void>((r) => {
      open = r;
    });
    gate.current = { promise, open };
  }
  const [bounds, setBounds] = useState<{ min: string; max: string } | null>(null);
  const [daysByOutlet, setDaysByOutlet] = useState<Record<string, number>>({});
  // Saved days of names that are not one of the 46 HQ outlets. They stay in Supabase but no page uses them.
  const [hidden, setHidden] = useState<{ key: string; days: number }[]>([]);
  const [ranging, setRanging] = useState(0);
  // The day_summary rows. The map is the truth, the state is what pages see. `table` remembers when the table is known to be missing, so
  // an upload does not ask for it again.
  const summaryMap = useRef<Map<string, SummaryRow>>(new Map());
  const summaryLoaded = useRef(false);
  const summaryTable = useRef<"unknown" | "yes" | "no">("unknown");
  const summaryRun = useRef<Promise<void> | null>(null);
  const [daySummary, setDaySummary] = useState<DaySummary>({ status: "idle", rows: [], mismatch: 0 });
  const [load, setLoad] = useState<LoadState>({ stage: supabase ? "index" : "done", done: 0, total: 0 });
  // Days that have arrived out of every saved day, over every request of this page load, so the ring shows how far the loading really is.
  const track = useRef({ done: 0, total: 0 });
  const advance = useCallback((byDone: number) => {
    track.current = { ...track.current, done: Math.min(track.current.total, track.current.done + byDone) };
    setLoad((l) => ({ ...l, done: track.current.done, total: track.current.total }));
  }, []);
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<Checklist>({});
  const [requests, setRequests] = useState<DeleteRequest[]>([]);
  const { userId, label, email } = useAuth();
  const who = label || email;

  const commit = useCallback((s: Store) => {
    storeRef.current = s;
    setStore(s);
    setCurO((o) => {
      if (o) return o;
      const k = firstKeyWithItems(s);
      if (k) {
        const ok = s[k].ok;
        setCurD(datesFor(s, ok).slice(-1)[0] ?? s[k].date);
        return ok;
      }
      return o;
    });
  }, []);

  const refreshIndex = useCallback(() => {
    const counts: Record<string, number> = {};
    let min = "";
    let max = "";
    indexRef.current.forEach((v) => {
      counts[v.ok] = (counts[v.ok] ?? 0) + 1;
      if (!min || v.iso < min) min = v.iso;
      if (!max || v.iso > max) max = v.iso;
    });
    setDaysByOutlet(counts);
    setBounds(min ? { min, max } : null);
  }, []);

  // Fetches the saved days with these ids and adds them to the store. Ids already loaded or already being fetched are skipped. A
  // few ids are asked for by id. Many are asked for as one range of dates, which is one request however many days it holds.
  const fetchNow = useCallback(
    async (ids: string[]): Promise<boolean> => {
      if (!supabase) return true;
      // A short copy (slim) of a day does not count as loaded: the full day replaces it.
      const want = ids.filter((id) => (!(id in storeRef.current) || isSlim(storeRef.current[id])) && !pending.current.has(id));
      if (!want.length) return true;
      want.forEach((id) => pending.current.add(id));
      setRanging((n) => n + 1);
      let arrived = 0;
      const arrive = (n: number) => {
        const k = Math.min(n, want.length - arrived);
        arrived += k;
        advance(k);
      };
      try {
        type Row = { id: string; data: (Day & { __cl?: Checklist }) | null };
        // Adds the rows to the store. A day already here may hold newer changes, so it is kept. Only the 46 HQ outlets are kept.
        const absorb = (rows: Row[]) => {
          const next: Store = { ...storeRef.current };
          rows.forEach((r) => {
            if (r.id === CL_ID) {
              if (r.data?.__cl) setChecklist(r.data.__cl);
            } else if (r.data && HQ.isHqKey(r.data.ok) && (!(r.id in next) || isSlim(next[r.id]))) next[r.id] = r.data;
          });
          commit(next);
        };
        const isos = want.map((id) => indexRef.current.get(id)?.iso).filter((x): x is string => !!x);
        if (want.length > CHUNK && isos.length === want.length) {
          const from = isos.reduce((a, b) => (a < b ? a : b));
          const to = isos.reduce((a, b) => (a > b ? a : b));
          // The range is read month by month, a few months at a time. Each month goes into the store as soon as it has arrived.
          const parts = monthParts(from, to);
          let next = 0;
          let stop = false;
          const worker = async () => {
            while (!stop) {
              const part = parts[next++];
              if (!part) return;
              try {
                absorb(
                  await readDayPages<Row>((after, limit) => {
                    const q = supabase!.from("datasets_light").select("id,data").in("outlet_key", HQ_KEYS).gte("date_iso", part.from).lte("date_iso", part.to);
                    return (after === null ? q : q.gt("id", after)).order("id").limit(limit);
                  }, arrive),
                );
              } catch (e) {
                stop = true; // the other months stop too; the error is reported once
                throw e;
              }
            }
          };
          await Promise.all(Array.from({ length: Math.min(PARALLEL_MONTHS, parts.length) }, worker));
          // Every day the index lists must have arrived. If not, say so instead of showing figures that look complete.
          const missing = want.filter((id) => !(id in storeRef.current) || isSlim(storeRef.current[id])).length;
          if (missing) throw new Error(`${missing} of ${want.length} saved days did not arrive`);
        } else {
          const got: Row[] = [];
          for (let i = 0; i < want.length; i += CHUNK) {
            // A request that fails (a dropped connection, a timeout) is tried again, so a page is not left with only some of its days.
            const { data, error } = await withRetry(async () => await supabase!.from("datasets_light").select("id,data").in("id", want.slice(i, i + CHUNK)), { failed: (r) => !!r.error });
            if (error) throw error;
            got.push(...(data || []));
            arrive(Math.min(CHUNK, want.length - i));
          }
          absorb(got);
        }
        return true;
      } catch (e) {
        reportError(e, { what: "load those days from Supabase" });
        return false;
      } finally {
        want.forEach((id) => pending.current.delete(id));
        advance(want.length - arrived); // a failed or short request still ends, so the ring never waits for days that will not come
        setRanging((n) => n - 1);
      }
    },
    [commit, advance],
  );
  // Every request that is running now. A page that asks for days another page is already fetching waits for that fetch too, so when
  // ensureRange finishes every day asked for is really in the store, on every device, however many pages asked at once.
  const inflight = useRef<Set<Promise<boolean>>>(new Set());
  const fetchDays = useCallback(
    (ids: string[]): Promise<boolean> => {
      const p = fetchNow(ids);
      inflight.current.add(p);
      void p.finally(() => inflight.current.delete(p));
      return p;
    },
    [fetchNow],
  );

  const ensureRange = useCallback(
    async (span: DateSpan) => {
      await gate.current!.promise;
      const need: string[] = [];
      indexRef.current.forEach((v, id) => {
        if ((!span.from || v.iso >= span.from) && (!span.to || v.iso <= span.to)) need.push(id);
      });
      await fetchDays(need);
      await Promise.all([...inflight.current]);
    },
    [fetchDays],
  );

  // The latest week of full days, each outlet's latest day and its latest counted day, and the checklist. A page that is opened first reads them at
  // start; a page reached from a Sales page (which does not) asks for them here. It reads them once; later calls wait for the same read.
  const ensureLatest = useCallback((): Promise<void> => {
    if (latestRun.current) return latestRun.current;
    const run = (async () => {
      await gate.current!.promise;
      const plan = latestPlan.current;
      if (!plan) return;
      await Promise.all([fetchDays(plan.inWindow), fetchDays(plan.extras)]);
      await Promise.all([...inflight.current]);
    })();
    latestRun.current = run;
    return run;
  }, [fetchDays]);

  // Every day of one outlet (about a year of one outlet, not of all 46). For the outlet card, which adds up all the days of its outlet. Read once for each outlet.
  const outletRuns = useRef<Map<string, Promise<void>>>(new Map());
  const ensureOutlet = useCallback(
    (ok: string): Promise<void> => {
      const hit = outletRuns.current.get(ok);
      if (hit) return hit;
      const run = (async () => {
        if (!supabase || !ok) return;
        await gate.current!.promise;
        // Nothing to read when every day of the outlet is in already (a page that read every day).
        let missing = 0;
        indexRef.current.forEach((v, id) => {
          if (v.ok === ok && (!(id in storeRef.current) || isSlim(storeRef.current[id]))) missing++;
        });
        if (!missing) return;
        setRanging((n) => n + 1);
        try {
          type OutletRow = { id: string; data: Day | null };
          const rows = await readDayPages<OutletRow>((after, limit) => {
            const q = supabase!.from("datasets_light").select("id,data").eq("outlet_key", ok);
            return (after === null ? q : q.gt("id", after)).order("id").limit(limit);
          });
          const merged: Store = { ...storeRef.current };
          rows.forEach((r) => {
            if (r.data && HQ.isHqKey(r.data.ok) && (!(r.id in merged) || isSlim(merged[r.id]))) merged[r.id] = r.data;
          });
          commit(merged);
        } catch (e) {
          outletRuns.current.delete(ok); // so the next ask tries again
          reportError(e, { what: "load the days of this outlet from Supabase" });
        } finally {
          setRanging((n) => n - 1);
        }
      })();
      outletRuns.current.set(ok, run);
      return run;
    },
    [commit],
  );

  // Reads the short copy of every saved day (day_slim: no stock movement, no stock count) into the store, for the pages that draw only sales.
  // A day already in the store (a full day) is kept. It is read once; a later call gets the same answer. It returns false when it could not
  // read them all, and the page then goes back to reading the full days. A short day is marked _tier "slim": a full read replaces it, and it is never saved.
  const slimRun = useRef<Promise<boolean> | null>(null);
  const ensureSlim = useCallback((): Promise<boolean> => {
    if (!supabase) return Promise.resolve(true);
    if (slimRun.current) return slimRun.current;
    const run = (async () => {
      await gate.current!.promise;
      const isos = [...indexRef.current.values()].map((v) => v.iso);
      if (!isos.length) return true;
      const from = isos.reduce((a, b) => (a < b ? a : b));
      const to = isos.reduce((a, b) => (a > b ? a : b));
      const parts = monthParts(from, to);
      setRanging((n) => n + 1);
      try {
        type SlimRow = { id: string; data: Day | null; updated_at: string | null };
        const keep = (r: SlimRow, into: Store) => !!r.data && HQ.isHqKey(r.data.ok) && !(r.id in into);
        // The copy kept in this browser (see lib/slim-cache.ts): when it holds every day the index lists, only the days changed since it was made are read.
        // Any doubt (no copy, a day missing, an error) and the days are read from Supabase as before, which also renews the copy.
        const owner = userId ?? "";
        const cached = await readSlimCache<Day>(owner);
        if (cached.size) {
          try {
            const since = sinceOf(cached);
            const changed = since
              ? await readAllPages<SlimRow>((a, b) => supabase!.from("day_slim").select("id,data,updated_at").in("outlet_key", HQ_KEYS).gte("updated_at", since).order("id").range(a, b))
              : [];
            const fresh: CachedDay<Day>[] = changed.filter((r) => r.data && r.updated_at && HQ.isHqKey(r.data.ok)).map((r) => ({ id: r.id, data: r.data as Day, u: r.updated_at as string }));
            const plan = mergeCached(cached, fresh, new Set(indexRef.current.keys()));
            if (!plan.missing.length) {
              const merged: Store = { ...storeRef.current };
              let added = 0;
              plan.rows.forEach((c, id) => {
                if (!(id in merged)) {
                  merged[id] = c.data;
                  added++;
                }
              });
              commit(merged);
              advance(added);
              void writeSlimCache(owner, fresh, { drop: plan.dropped });
              return true;
            }
          } catch (e) {
            console.error("slim cache", e); // falls through to reading every month
          }
        }
        const fromSupabase: CachedDay<Day>[] = [];
        let skipped = false;
        let next = 0;
        const worker = async () => {
          for (;;) {
            const part = parts[next++];
            if (!part) return;
            // A month whose days are all in the store already (full days from another page) is not read again.
            let inMonth = 0;
            let held = 0;
            indexRef.current.forEach((v, id) => {
              if (v.iso >= part.from && v.iso <= part.to) {
                inMonth++;
                if (id in storeRef.current) held++;
              }
            });
            if (inMonth === held) {
              skipped = true;
              continue;
            }
            const rows = await readAllPages<SlimRow>((a, b) =>
              supabase!.from("day_slim").select("id,data,updated_at").in("outlet_key", HQ_KEYS).gte("date_iso", part.from).lte("date_iso", part.to).order("id").range(a, b),
            );
            const merged: Store = { ...storeRef.current };
            let added = 0;
            rows.forEach((r) => {
              if (r.data && r.updated_at && HQ.isHqKey(r.data.ok)) fromSupabase.push({ id: r.id, data: r.data, u: r.updated_at });
              if (keep(r, merged)) {
                merged[r.id] = r.data as Day;
                added++;
              }
            });
            commit(merged);
            advance(added);
          }
        };
        await Promise.all(Array.from({ length: Math.min(PARALLEL_SLIM, parts.length) }, worker));
        // Every day the index lists must be here, as a full day or a short one. If not, the page reads the full days instead of showing a partial picture.
        const missing = [...indexRef.current.keys()].filter((id) => !(id in storeRef.current)).length;
        if (missing) throw new Error(`${missing} saved days are missing from the short copy`);
        if (!skipped) void writeSlimCache(owner, fromSupabase, { replace: true }); // every day was read, so this is a complete copy
        return true;
      } catch (e) {
        console.error("ensureSlim", e);
        return false;
      } finally {
        setRanging((n) => n - 1);
      }
    })();
    slimRun.current = run;
    return run;
  }, [commit, advance, userId]);

  // Compares the summary rows with the index of saved days and tells the pages what they can use.
  const publishSummary = useCallback(() => {
    if (!summaryLoaded.current) return;
    let mismatch = 0;
    indexRef.current.forEach((_, id) => {
      if (!summaryMap.current.has(id)) mismatch++;
    });
    summaryMap.current.forEach((_, id) => {
      if (!indexRef.current.has(id)) mismatch++;
    });
    const rows = [...summaryMap.current.values()];
    setDaySummary({ status: rows.length > 0 && mismatch === 0 ? "ready" : "incomplete", rows, mismatch });
  }, []);

  // Reads the summary (small rows, 1000 to a page). When the table is not there yet the page simply keeps reading the full days.
  const ensureSummary = useCallback((): Promise<void> => {
    if (!supabase) {
      setDaySummary({ status: "missing", rows: [], mismatch: 0 }); // no cloud, so the page reads the days it has
      return Promise.resolve();
    }
    if (summaryRun.current) return summaryRun.current;
    const run = (async () => {
      await gate.current!.promise; // the index is read first, to compare against
      setDaySummary((d) => ({ ...d, status: "loading" }));
      setRanging((n) => n + 1);
      try {
        const rows = await readAllPages<SummaryRow>((a, b) => supabase!.from("day_summary").select(SUMMARY_COLUMNS).order("id").range(a, b));
        summaryTable.current = "yes";
        summaryMap.current = new Map(rows.filter((r) => HQ.isHqKey(r.outlet_key)).map((r) => [r.id, r]));
        summaryLoaded.current = true;
        publishSummary();
      } catch (e) {
        if (isMissingTable(e)) {
          summaryTable.current = "no";
          setDaySummary({ status: "missing", rows: [], mismatch: 0 });
        } else {
          reportError(e, { what: "load the day summary" });
          setDaySummary({ status: "error", rows: [], mismatch: 0 });
        }
      } finally {
        setRanging((n) => n - 1);
      }
    })();
    summaryRun.current = run;
    return run;
  }, [publishSummary]);

  /* cloud load once on mount: the index, then the latest month and the latest day of each outlet */
  useEffect(() => {
    if (!supabase) {
      gate.current!.open();
      return;
    }
    let alive = true;
    (async () => {
      try {
        const rows = await readIndex();
        if (!alive) return;
        const map = new Map<string, { ok: string; iso: string }>();
        const latest = new Map<string, { id: string; iso: string }>();
        const latestCounted = new Map<string, { id: string; iso: string }>(); // each outlet's latest day that has a stock count
        const always: string[] = [CL_ID];
        const notHq = new Map<string, number>();
        let max = "";
        for (const r of rows) {
          if (r.id === CL_ID) continue;
          if (!HQ.isHqKey(r.outlet_key ?? "")) {
            notHq.set(r.outlet_key ?? "(none)", (notHq.get(r.outlet_key ?? "(none)") ?? 0) + 1);
            continue;
          }
          if (!r.date_iso) {
            always.push(r.id); // a day saved before the date column existed: its range is unknown, so load it
            continue;
          }
          const ok = r.outlet_key ?? "";
          map.set(r.id, { ok, iso: r.date_iso });
          if (r.date_iso > max) max = r.date_iso;
          const l = latest.get(ok);
          if (!l || r.date_iso > l.iso) latest.set(ok, { id: r.id, iso: r.date_iso });
          if (Number(r.n_counts) > 0) {
            const c = latestCounted.get(ok);
            if (!c || r.date_iso > c.iso) latestCounted.set(ok, { id: r.id, iso: r.date_iso });
          }
        }
        indexRef.current = map;
        setHidden([...notHq].map(([key, days]) => ({ key, days })).sort((a, b) => b.days - a.days));
        refreshIndex();
        gate.current!.open();
        // The progress is out of every saved day, so the ring only ever goes forward, whichever page asked for the days.
        track.current.total = map.size + always.length;
        setLoad((l) => ({ ...l, stage: "days", total: track.current.total }));
        const start = max ? isoMinus(max, WINDOW_DAYS - 1) : "";
        const inWindow = [...map.entries()].filter(([, v]) => v.iso >= start).map(([id]) => id);
        // The latest week as one range, and a few single days: each outlet's latest day and its latest day with a stock count (so the
        // Outlets page and the Dashboard show the same outlets on every computer, whatever page was opened first) and anything saved without a date.
        const extras = [...new Set([...always, ...[...latest.values()].map((l) => l.id), ...[...latestCounted.values()].map((l) => l.id)])].filter((id) => !inWindow.includes(id));
        latestPlan.current = { inWindow, extras }; // ensureLatest reads the same days later, for a page that needs them and was not the first one opened
        // Opened on a page that draws only sales: it needs the short copy of every day and nothing else. The latest week of full days is not read now; any
        // page that needs full days reads every full day through the data gate anyway. Only the checklist row and undated days (a few) are read, with the short copy.
        if (isSlimPage(window.location.pathname)) {
          const [ok] = await Promise.all([fetchDays(always), ensureSlim()]); // if the short copy fails, the data gate reads the full days instead
          if (alive) {
            setCloud(ok ? "synced" : "error");
            setLoad((l) => ({ ...l, stage: "done" }));
          }
          return;
        }
        const [a, b] = await Promise.all([fetchDays(inWindow), fetchDays(extras)]);
        const ok = a && b;
        if (alive) {
          setCloud(ok ? "synced" : "error");
          setLoad((l) => ({ ...l, stage: "done" }));
        }
      } catch (e) {
        gate.current!.open();
        if (alive) {
          setLoad((l) => ({ ...l, stage: "done" }));
          setCloud("error");
          reportError(e, { what: "load your data from Supabase", retry: () => window.location.reload() });
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [fetchDays, refreshIndex, ensureSlim]);

  // Saves the days to Supabase. Returns null when it worked, or the error so the caller can tell the person.
  const cloudSave = useCallback(async (s: Store, keys: Set<string>, onSaved?: (done: number, total: number) => void): Promise<unknown> => {
    if (!supabase) return null;
    // A short copy of a day (no stock movement, no stock count) must never be saved: it would overwrite the full day. The database refuses it too.
    const slimKey = [...keys].find((k) => isSlim(s[k]));
    if (slimKey) {
      const e = new Error(`Refused to save ${slimKey}: the day was not loaded in full. Reload the page and try again.`);
      console.error("cloudSave", e);
      setCloud("error");
      return e;
    }
    // A day is worth saving when it has POS sales, stock items, stock movement or platform figures. A ZEONIQ/POS upload has only
    // sales (no count or movement on that day yet), a Grab, Shopee, App or FoodPanda upload has no stock items, and a Stock Movement
    // upload has only movement — all must still be saved. Without the POS check, a day that carries only ZEONIQ sales for an outlet
    // not already in the index was dropped, so a month uploaded as POS-only (e.g. January) kept just the few outlets that also had
    // other data. A day already saved is saved again, so a corrected file can clear it.
    const ks = [...keys].filter((k) => s[k] && (s[k].sales || s[k].items?.length || (s[k].mv && Object.keys(s[k].mv).length) || Object.keys(s[k].platforms ?? {}).length || indexRef.current.has(k)));
    if (!ks.length) {
      setCloud("synced");
      return null;
    }
    try {
      setCloud("loading");
      for (let i = 0; i < ks.length; i += 20) {
        // `counts` (every stock-count document's full item list) is only used at ingest time to derive items/nCounts/openDoc/
        // closeDoc, which are stored separately and read instead, so it is dropped here to keep the row small. The datasets_light
        // view strips it from older rows on read; this keeps new rows from carrying it at all.
        const rows = ks.slice(i, i + 20).map((k) => ({ id: k, outlet: s[k].outlet, outlet_key: s[k].ok, date: s[k].date, date_iso: toIsoDate(s[k].date) || null, data: { ...s[k], counts: {} } }));
        const { error } = await supabase.from("datasets").upsert(rows);
        if (error) throw error;
        // The short rows of the same days (day_summary) are kept in step by the database, in the same transaction as the save (trigger datasets_sync_day_summary).
        // Only the copy in memory is brought up to date here, so the Count & GRN page shows the new days at once.
        ks.slice(i, i + 20).forEach((k) => {
          const r = daySummaryRow(k, s[k]);
          if (r) summaryMap.current.set(r.id, r);
        });
        // The GRN cross-check rows of the same days are kept in step too. This never fails the save (see grn-check-db.ts).
        await saveGrnChecks(ks.slice(i, i + 20).map((k): [string, Day] => [k, s[k]]));
        onSaved?.(Math.min(i + 20, ks.length), ks.length);
      }
      ks.forEach((k) => {
        const iso = toIsoDate(s[k].date);
        if (iso) indexRef.current.set(k, { ok: s[k].ok, iso });
      });
      refreshIndex();
      if (summaryLoaded.current) publishSummary();
      setCloud("saved");
      setTimeout(() => setCloud("synced"), 1500);
      return null;
    } catch (e) {
      console.error("cloudSave", e);
      setCloud("error");
      return e;
    }
  }, [refreshIndex, publishSummary]);

  const saveChecklist = useCallback(async (cl: Checklist): Promise<unknown> => {
    if (!supabase) return null;
    const { error } = await supabase.from("datasets").upsert({ id: CL_ID, outlet: "Treeams", outlet_key: "__sys", date: "", data: { __cl: cl } });
    if (error) console.error("saveChecklist", error);
    return error ?? null;
  }, []);

  const loadRequests = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from("delete_requests").select("*").eq("status", "pending").order("created_at");
    if (error) reportError(error, { what: "load the delete requests" });
    else setRequests((data as DeleteRequest[]) || []);
  }, []);
  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleFiles = useCallback(
    async (files: File[]) => {
      if (busy.current) {
        toast.info("Still working on the last files", { description: "Wait for it to finish, then add more." });
        return;
      }
      busy.current = true;
      const total = files.length;
      // A file adds to a day that may already be saved (stock count after sales, say), so the day must be loaded in full before it is merged and saved,
      // or it would be saved over with only part of what it had. Only the days the files touch are loaded (plus two weeks either side, for the anomaly
      // check): the files are read once into a copy of the store to find them (quiet: nothing is shown or kept from that pass), then read again for real.
      // If that does not work, every saved day is loaded first, as before.
      setProgress({ done: 0, total, name: "Checking the days already saved", stage: "reading" });
      type Sinks = { names: Record<Kind, string[]>; cl: Checklist; grn: string[]; touched: Set<string>; failed: DialogItem[]; reads: FileRead[]; notes: DialogItem[]; clNew: boolean };
      const newSinks = (): Sinks => ({
        names: structuredClone(fileNames) as Record<Kind, string[]>,
        cl: structuredClone(checklist),
        grn: [],
        touched: new Set<string>(),
        failed: [],
        reads: [], // every file in the order chosen, for the result dialog
        notes: [], // things worth a look in files that were read fine, such as stores that matched no outlet
        clNew: false,
      });
      // The saved days to read in full: the touched days, and for each outlet the days within two weeks of the dates touched.
      const idsToRead = (touchedKeys: Set<string>): string[] => {
        const range = new Map<string, { from: string; to: string }>();
        touchedKeys.forEach((k) => {
          const bar = k.indexOf("|");
          const iso = bar > 0 ? toIsoDate(k.slice(bar + 1)) : "";
          if (!iso) return;
          const ok = k.slice(0, bar);
          const r = range.get(ok);
          if (!r) range.set(ok, { from: iso, to: iso });
          else {
            if (iso < r.from) r.from = iso;
            if (iso > r.to) r.to = iso;
          }
        });
        const ids: string[] = [];
        indexRef.current.forEach((v, id) => {
          const r = range.get(v.ok);
          if (r && v.iso >= addDaysIso(r.from, -14) && v.iso <= addDaysIso(r.to, 14)) ids.push(id);
        });
        return ids;
      };
      const readFiles = async (draft: Store, S: Sinks, quiet: boolean) => {
        const { names, cl, grn, touched, failed, reads, notes } = S;
        for (let i = 0; i < total; i++) {
          const f = files[i];
          if (!quiet) setStatus(`Parsing ${i + 1} of ${total}: ${f.name}…`);
          if (!quiet) setProgress({ done: i, total, name: f.name, stage: "reading" });
          const big = f.size > BIG_FILE_BYTES;
          // A big file is parsed on the main thread, so give the progress ring a beat to paint before the tab stalls on it.
          await new Promise((r) => setTimeout(r, big ? 60 : 0));
          const mine: string[] = [];
          const read: FileRead = { name: f.name, kind: "", days: 0 };
          reads.push(read);
          takeSkipped(); // forget names left out of the previous file
          if (f.size > MAX_FILE_BYTES) {
            failed.push({ name: f.name, detail: `This file is ${Math.round(f.size / 1048576)} MB, over the ${Math.round(MAX_FILE_BYTES / 1048576)} MB limit for reading in the browser. It looks like a whole-network export — please upload one outlet (or a shorter period) at a time.` });
            continue;
          }
          try {
            if (/\.pdf$/i.test(f.name)) {
              const parsed = await parseGrnPdf(await f.arrayBuffer());
              const keys = parsed.grns.map((g) => ingestGrn(draft, g)).filter((k): k is string => k !== null);
              for (const w of parsed.warnings) notes.push({ name: f.name, detail: w });
              if (keys.length && keys.length < parsed.grns.length) notes.push({ name: f.name, detail: `${parsed.grns.length - keys.length} of the ${parsed.grns.length} GRNs in this PDF could not be read or do not belong to an HQ outlet, so they were not kept.` });
              if (!keys.length) {
                const left = takeSkipped();
                failed.push({ name: f.name, detail: left.length ? `The storage in this PDF is not one of the 46 HQ outlets, so it was not kept: ${left.map((x) => `${x.name} (${x.reason})`).join("; ")}.` : "This PDF is not a readable GRN. No GRN number, date, storage or items were found in it." });
                continue;
              }
              grn.push(f.name);
              names.grn.push(f.name);
              read.kind = "GRN";
              mine.push(...new Set(keys));
            } else {
              const bytes = new Uint8Array(await f.arrayBuffer());
              // Grab, Shopee, App and FoodPanda exports have their own reader: it needs every sheet, exact dates and, for a CSV, the text as written.
              const platformOf = (csv: boolean) => {
                const sheets = readSheets(XLSX, bytes, csv);
                const p = detectPlatform(sheets);
                return p ? parsePlatformSheets(sheets, p) : null;
              };
              const csvPlatform = /\.csv$/i.test(f.name) ? platformOf(true) : null;
              const wb = csvPlatform ? null : XLSX.read(bytes, { type: "array", dense: true });
              const k = wb ? detect(wb) : null;
              const platform = csvPlatform ?? (wb && (k === null || k === "apporders") ? platformOf(false) : null);
              if (platform) {
                const got = ingestPlatform(draft, platform);
                if (!got.length) {
                  failed.push({ name: f.name, detail: `This ${platform.platform} file was recognised, but none of its rows matched an outlet in ${platform.month}.${platform.issues.filter((x) => x.severity !== "info").map((x) => " " + x.message).join("")}` });
                  continue;
                }
                mine.push(...got);
                names.channels.push(f.name);
                read.kind = `${platform.platform} orders`;
                // The dialog speaks plain words. The exact wording stays in the console for Finance, and a finding that is a Finance decision is not shown.
                for (const x of platform.issues) {
                  if (x.severity === "info") continue;
                  console.info(`[${f.name}] ${x.code}: ${x.message}`);
                  if (x.plain !== "") notes.push({ name: f.name, detail: x.plain ?? x.message });
                }
              } else if (wb) {
                const R = rowsOf(wb);
                if (k === "stockcount") mine.push(...ingestCountWorkbook(draft, wb)); // every sheet: one file can hold a count for each day
                else if (k === "movement") mine.push(...ingestMovement(draft, R));
                else if (k === "sales") mine.push(...ingestSales(draft, R));
                else if (k === "apporders") mine.push(...ingestAppOrders(draft, R));
                else if (k === "checklist") {
                  if (!ingestChecklist(cl, R)) {
                    failed.push({ name: f.name, detail: "The file was recognised as a checklist report, but no checklist rows could be read from it." });
                    continue;
                  }
                  S.clNew = true;
                  read.kind = "Checklist";
                } else {
                  failed.push({ name: f.name, detail: "This file was not recognised as a Zeoniq, Codemax, TreeAMS, Grab or Shopee export. Check that it is the right report." });
                  continue;
                }
                if (k !== "checklist" && !mine.length) {
                  const left = takeSkipped();
                  const unposted = takeNotPosted();
                  failed.push({ name: f.name, detail: left.length ? `None of the outlets in this file are among the 46 HQ outlets, so nothing was kept: ${left.map((x) => `${x.name} (${x.reason})`).join("; ")}.` : unposted.length ? `Every count document in this file was not posted (${notPostedText(unposted)}), so nothing was kept.` : "The file was recognised, but no outlet or date could be read from it." });
                  continue;
                }
                if (k) {
                  names[NAME_OF[k]].push(f.name);
                  read.kind = KIND_LABEL[k] ?? "";
                }
              }
            }
          } catch (e) {
            console.error("parse fail", f.name, e);
            failed.push({ name: f.name, detail: `This file could not be opened. It may be damaged, password protected or not the right type. (${e instanceof Error ? e.message : String(e)})` });
            continue;
          }
          // Names in the file that are not HQ outlets were left out. Say so, so nobody wonders where they went.
          const left = takeSkipped();
          if (left.length) notes.push({ name: f.name, detail: `Left out because they are not one of the 46 HQ outlets: ${left.map((x) => `${x.name} (${x.reason})`).join("; ")}.` });
          // Only a posted count is kept. Say how many documents were skipped, so nobody wonders why a count is missing.
          const unposted = takeNotPosted();
          if (unposted.length) notes.push({ name: f.name, detail: `Skipped because they were not posted counts: ${notPostedText(unposted)}.` });
          read.days = mine.length;
          for (const key of mine) {
            touched.add(key);
            const d = draft[key];
            d.files = d.files || [];
            if (!d.files.includes(f.name)) d.files.push(f.name);
          }
        }
      };
      let draft: Store = storeRef.current;
      let S: Sinks = newSinks();
      try {
        let loadedAll = false;
        try {
          const dry = newSinks();
          await readFiles(structuredClone(storeRef.current), dry, true);
          const ok = await fetchDays(idsToRead(dry.touched));
          await Promise.all([...inflight.current]);
          if (!ok) throw new Error("some of the days the files touch could not be read");
        } catch (e) {
          console.error("upload: reading only the touched days failed, loading every saved day", e);
          await ensureRange(NO_SPAN);
          loadedAll = true;
        }
        draft = structuredClone(storeRef.current);
        S = newSinks();
        await readFiles(draft, S, false);
        // A day that a file touched must be a full day by now. If one is still a short copy, load every saved day and read the files again.
        if (!loadedAll && [...S.touched].some((k) => isSlim(draft[k]))) {
          console.error("upload: a touched day was still a short copy, loading every saved day");
          await ensureRange(NO_SPAN);
          draft = structuredClone(storeRef.current);
          S = newSinks();
          await readFiles(draft, S, false);
        }
        const { names, cl, grn, touched, failed, reads, notes } = S;
        const clNew = S.clNew;
        const ok = total - failed.length;
        const now = new Date().toISOString();
        touched.forEach((key) => {
          if (draft[key]) {
            draft[key].upAt = now;
            if (who) draft[key].upBy = who;
          }
        });
        // Counts that look like data entry mistakes are found as the files are read. They are saved exactly as they are and only flagged.
        const touchedDays = new Set([...touched].filter((k) => draft[k]).map((k) => `${draft[k].ok}|${toIsoDate(draft[k].date)}`));
        const flaggedNew = touchedDays.size ? anomaliesOf(draft).filter((a) => touchedDays.has(`${a.ok}|${a.iso}`)) : [];
        if (flaggedNew.length) {
          const show = flaggedNew.slice(0, 5).map((a) => `${a.item}, ${a.outlet}, ${a.iso}: ${a.phys} counted, ${a.sys} in the system (${a.rm < 0 ? "−" : "+"}RM ${Math.round(Math.abs(a.rm)).toLocaleString("en")})`);
          notes.push({ name: `${flaggedNew.length} ${flaggedNew.length === 1 ? "count" : "counts"} flagged as likely data entry mistakes`, detail: `${show.join("; ")}${flaggedNew.length > 5 ? `; and ${flaggedNew.length - 5} more` : ""}. They are saved as they are and flagged on the Food variance pages.` });
        }
        setGrnDocs((g) => [...g, ...grn]);
        setFileNames(names);
        if (clNew) setChecklist(cl);
        commit(draft);
        setStatus(`${ok} file(s) added.`);

        let saveError: unknown = null;
        // The save reports how many outlet days are in, so the ring on the page shows the real progress. If it fails, the person can try again.
        const save = async () => {
          setProgress({ done: 0, total: touched.size, name: "", stage: "saving" });
          let err = await cloudSave(draft, touched, (done, tot) => setProgress({ done, total: tot, name: "", stage: "saving" }));
          if (!err && clNew) err = await saveChecklist(cl);
          return err;
        };
        if (supabase && (touched.size || clNew)) {
          saveError = await save();
          while (saveError) {
            const d = describeError(saveError, "save to Supabase");
            setProgress(null);
            if (!(await saveFailedDialog({ text: d.text, detail: d.detail }))) break;
            saveError = await save();
          }
        }

        if (!saveError) {
          const report = buildReport(reads, failed, notes);
          const added = report.counts.added + report.counts.warning;
          if (report.allFailed) {
            void uploadResultDialog(report);
          } else if (report.needsLook) {
            toast.warning(`${added} of ${total} ${total === 1 ? "file" : "files"} added`, {
              id: UPLOAD_TOAST,
              description: report.counts.failed ? `${report.counts.failed} could not be read.` : "Added, with something to check.",
              duration: 10000,
              action: { label: "See details", onClick: () => void uploadResultDialog(report) },
            });
            void uploadResultDialog(report);
          } else {
            // A checklist saves to its own row, not an outlet day, so count it in the message instead of showing "0 days".
            const saved = [touched.size ? `${touched.size} outlet ${touched.size === 1 ? "day" : "days"}` : "", clNew ? "the checklist" : ""].filter(Boolean).join(" and ");
            toast.success(`${ok} ${ok === 1 ? "file" : "files"} added`, { id: UPLOAD_TOAST, description: supabase ? `${saved || "Nothing new"} saved to Supabase.` : "Kept on this computer only.", duration: 6000 });
          }
        }
      } catch (e) {
        toast.dismiss(UPLOAD_TOAST);
        reportError(e, { what: "read those files", dialog: true });
      } finally {
        busy.current = false;
        setProgress(null);
      }
    },
    [fileNames, checklist, who, commit, cloudSave, saveChecklist, ensureRange, fetchDays],
  );

  const deleteDay = useCallback(
    async (key: string) => {
      const gone = storeRef.current[key];
      const label = gone ? `${gone.outlet}, ${gone.date}` : "that day";
      if (supabase) {
        const { error } = await supabase.from("datasets").delete().eq("id", key);
        if (error) {
          setCloud("error");
          reportError(error, { what: `delete ${label}`, dialog: true });
          return;
        }
        await supabase
          .from("delete_requests")
          .update({ status: "approved", resolved_by: userId, resolved_at: new Date().toISOString() })
          .eq("dataset_id", key)
          .eq("status", "pending");
        summaryMap.current.delete(key); // the database removes the short row with the day (trigger datasets_sync_day_summary)
        await deleteGrnChecks(key);
      }
      indexRef.current.delete(key);
      refreshIndex();
      publishSummary();
      const next = { ...storeRef.current };
      delete next[key];
      storeRef.current = next;
      setStore(next);
      setCurD((d) => (curO && d && curO + "|" + d === key ? (datesFor(next, curO).slice(-1)[0] ?? null) : d));
      await loadRequests();
      toast.success(`Deleted ${label}`, { description: "Removed for everyone." });
    },
    [userId, curO, loadRequests, refreshIndex, publishSummary],
  );

  const requestDelete = useCallback(
    async (key: string) => {
      const d = storeRef.current[key];
      if (!d || !supabase) return;
      const { error } = await supabase.from("delete_requests").insert({ dataset_id: key, outlet: d.outlet, date: d.date, requested_by: userId, requester_email: who });
      if (error) reportError(error, { what: "send the delete request" });
      else toast.success("Delete requested", { description: `${d.outlet}, ${d.date}. An admin will review it.` });
      await loadRequests();
    },
    [userId, who, loadRequests],
  );

  const rejectRequest = useCallback(
    async (id: string) => {
      if (supabase) {
        const { error } = await supabase.from("delete_requests").update({ status: "rejected", resolved_by: userId, resolved_at: new Date().toISOString() }).eq("id", id);
        if (error) reportError(error, { what: "reject the request" });
        else toast.success("Request rejected");
      }
      await loadRequests();
    },
    [userId, loadRequests],
  );

  const loadSample = useCallback(() => {
    const draft: Store = structuredClone(storeRef.current);
    const d = ensure(draft, "AMPANG|24/11/2026", "Ampang", "24/11/2026");
    Object.assign(d, {
      items: SAMPLE_ITEMS,
      sample: true,
      nCounts: 2,
      openDoc: "SC/RM/26/0018607",
      closeDoc: "SC/RM/26/0018633",
      sales: { pizzas: 78, units: 149, net: 1275.29 },
      sum: { sales: 1275.29, ideal: 338.47, actual: 1705.79 },
      mv: SAMPLE_MV,
    });
    setGrnDocs((g) => (g.length ? g : ["GRN_26_0010309.pdf", "GRN_26_0010333.pdf"]));
    setFileNames((f) => (f.grn.length ? f : { ...f, grn: ["GRN_26_0010309.pdf", "GRN_26_0010333.pdf"] }));
    storeRef.current = draft;
    setStore(draft);
    setCurO("AMPANG");
    setCurD("24/11/2026");
    toast.success("Sample day loaded", { description: "Ampang, 24 Nov 2026. It is not saved to Supabase." });
  }, []);

  const clearAll = useCallback(async () => {
    storeRef.current = {};
    setStore({});
    indexRef.current = new Map();
    refreshIndex();
    setGrnDocs([]);
    setFileNames(emptyNames());
    setCurO(null);
    setCurD(null);
    setStatus("");
    setChecklist({});
    setRequests([]);
    if (supabase) {
      const { error } = await supabase.from("datasets").delete().neq("id", "__none__");
      if (!error) await clearGrnChecks();
      summaryMap.current = new Map();
      publishSummary();
      setCloud(error ? "error" : "synced");
      if (error) {
        reportError(error, { what: "clear the saved data", dialog: true });
        return;
      }
    }
    toast.success("All data cleared");
  }, [refreshIndex, publishSummary]);

  const setOutlet = useCallback((o: string) => {
    setCurO(o);
    setCurD((d) => {
      const dts = datesFor(storeRef.current, o);
      return d && dts.includes(d) ? d : (dts[dts.length - 1] ?? null);
    });
  }, []);

  const cur = curO && curD ? (store[curO + "|" + curD] ?? null) : null;
  // The Sales pages read the uploaded sales from lib/real-sales. It is rebuilt here, before the pages render, and its version
  // goes to the pages so they drop what they remembered.
  // The Shopee invoices (commission and ads) are read once and set on the days, so By channel and P&L count the real fees. The figures are built
  // again when they arrive.
  const shopeeInvoices = useShopeeInvoices();
  const salesVer = useMemo(() => setRealSales(store, shopeeInvoices.rows), [store, shopeeInvoices.rows]);
  const value = useMemo<Ctx>(
    () => ({ load, salesVer, store, curO, curD, cur, setOutlet, setDate: setCurD, grnDocs, fileNames, cloud, status, progress, bounds, daysByOutlet, hidden, ensureRange, ensureSlim, ensureLatest, ensureOutlet, ranging: ranging > 0, daySummary, ensureSummary, handleFiles, loadSample, clearAll, openCode, setOpenCode, checklist, requests, deleteDay, requestDelete, rejectRequest }),
    [load, salesVer, store, curO, curD, cur, setOutlet, grnDocs, fileNames, cloud, status, progress, bounds, daysByOutlet, hidden, ensureRange, ensureSlim, ensureLatest, ensureOutlet, ranging, daySummary, ensureSummary, handleFiles, loadSample, clearAll, openCode, checklist, requests, deleteDay, requestDelete, rejectRequest],
  );
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}
