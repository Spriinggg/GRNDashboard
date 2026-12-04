"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import type { Checklist, CloudState, Day, DeleteRequest, Kind, Store } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { supabase } from "@/lib/supabase";
import { datesFor, firstKeyWithItems, toIsoDate } from "@/lib/calc";
import { NO_SPAN, type DateSpan } from "@/lib/date-span";
import { detect, ensure, ingestCount, ingestMovement, ingestSales, rowsOf, takeSkipped } from "@/lib/parse";
import { anomaliesOf } from "@/lib/anomaly-lines";
import { HQ, HQ_KEYS } from "@/lib/hq-outlets";
import { withRetry } from "@/lib/retry";
import { ingestAppOrders, ingestChecklist, ingestGrn, parseGrnPdf } from "@/lib/parse-extra";
import { detectPlatform, parsePlatformSheets, readSheets } from "@/lib/platform-import";
import { ingestPlatform } from "@/lib/platform-ingest";
import { setRealSales } from "@/lib/real-sales";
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
async function readAllPages<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, onRows?: (n: number) => void): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    onRows?.(data?.length ?? 0);
    if ((data?.length ?? 0) < PAGE) return rows;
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
  /** True while days are being fetched. */
  ranging: boolean;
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
      const want = ids.filter((id) => !(id in storeRef.current) && !pending.current.has(id));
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
        const got: { id: string; data: (Day & { __cl?: Checklist }) | null }[] = [];
        const isos = want.map((id) => indexRef.current.get(id)?.iso).filter((x): x is string => !!x);
        if (want.length > CHUNK && isos.length === want.length) {
          const from = isos.reduce((a, b) => (a < b ? a : b));
          const to = isos.reduce((a, b) => (a > b ? a : b));
          got.push(...(await withRetry(() => readAllPages((a, b) => supabase!.from("datasets_light").select("id,data").in("outlet_key", HQ_KEYS).gte("date_iso", from).lte("date_iso", to).order("id").range(a, b), arrive))));
        } else {
          for (let i = 0; i < want.length; i += CHUNK) {
            // A request that fails (a dropped connection, a timeout) is tried again, so a page is not left with only some of its days.
            const { data, error } = await withRetry(async () => await supabase!.from("datasets_light").select("id,data").in("id", want.slice(i, i + CHUNK)), { failed: (r) => !!r.error });
            if (error) throw error;
            got.push(...(data || []));
            arrive(Math.min(CHUNK, want.length - i));
          }
        }
        const next: Store = { ...storeRef.current };
        got.forEach((r) => {
          if (r.id === CL_ID) {
            if (r.data?.__cl) setChecklist(r.data.__cl);
          } else if (r.data && HQ.isHqKey(r.data.ok) && !(r.id in next)) next[r.id] = r.data; // a day already here may hold newer changes, so keep it. Only the 46 HQ outlets are kept.
        });
        commit(next);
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

  /* cloud load once on mount: the index, then the latest month and the latest day of each outlet */
  useEffect(() => {
    if (!supabase) {
      gate.current!.open();
      return;
    }
    let alive = true;
    (async () => {
      try {
        const rows = await withRetry(() => readAllPages<{ id: string; outlet_key: string | null; date_iso: string | null; n_counts: string | null }>((a, b) => supabase!.from("datasets").select("id,outlet_key,date_iso,n_counts:data->>nCounts").order("id").range(a, b)));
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
  }, [fetchDays, refreshIndex]);

  // Saves the days to Supabase. Returns null when it worked, or the error so the caller can tell the person.
  const cloudSave = useCallback(async (s: Store, keys: Set<string>, onSaved?: (done: number, total: number) => void): Promise<unknown> => {
    if (!supabase) return null;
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
        onSaved?.(Math.min(i + 20, ks.length), ks.length);
      }
      ks.forEach((k) => {
        const iso = toIsoDate(s[k].date);
        if (iso) indexRef.current.set(k, { ok: s[k].ok, iso });
      });
      refreshIndex();
      setCloud("saved");
      setTimeout(() => setCloud("synced"), 1500);
      return null;
    } catch (e) {
      console.error("cloudSave", e);
      setCloud("error");
      return e;
    }
  }, [refreshIndex]);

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
      // A file adds to a day that may already be saved (stock count after sales, say). Load every saved day first, so the day
      // is never saved over with only part of what it had.
      setProgress({ done: 0, total, name: "Checking the days already saved", stage: "reading" });
      await ensureRange(NO_SPAN);
      const draft: Store = structuredClone(storeRef.current);
      const names = structuredClone(fileNames) as Record<Kind, string[]>;
      const cl: Checklist = structuredClone(checklist);
      const grn: string[] = [];
      const touched = new Set<string>();
      const failed: DialogItem[] = [];
      const reads: FileRead[] = []; // every file in the order chosen, for the result dialog
      const notes: DialogItem[] = []; // things worth a look in files that were read fine, such as stores that matched no outlet
      let clNew = false;
      try {
        for (let i = 0; i < total; i++) {
          const f = files[i];
          setStatus(`Parsing ${i + 1} of ${total}: ${f.name}…`);
          setProgress({ done: i, total, name: f.name, stage: "reading" });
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
              const key = ingestGrn(draft, await parseGrnPdf(await f.arrayBuffer()));
              if (!key) {
                const left = takeSkipped();
                failed.push({ name: f.name, detail: left.length ? `The storage in this PDF is not one of the 46 HQ outlets, so it was not kept: ${left.map((x) => `${x.name} (${x.reason})`).join("; ")}.` : "This PDF is not a readable GRN. No GRN number, date, storage or items were found in it." });
                continue;
              }
              grn.push(f.name);
              names.grn.push(f.name);
              read.kind = "GRN";
              mine.push(key);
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
                if (k === "stockcount") mine.push(...ingestCount(draft, R));
                else if (k === "movement") mine.push(...ingestMovement(draft, R));
                else if (k === "sales") mine.push(...ingestSales(draft, R));
                else if (k === "apporders") mine.push(...ingestAppOrders(draft, R));
                else if (k === "checklist") {
                  if (!ingestChecklist(cl, R)) {
                    failed.push({ name: f.name, detail: "The file was recognised as a checklist report, but no checklist rows could be read from it." });
                    continue;
                  }
                  clNew = true;
                  read.kind = "Checklist";
                } else {
                  failed.push({ name: f.name, detail: "This file was not recognised as a Zeoniq, Codemax, TreeAMS, Grab or Shopee export. Check that it is the right report." });
                  continue;
                }
                if (k !== "checklist" && !mine.length) {
                  const left = takeSkipped();
                  failed.push({ name: f.name, detail: left.length ? `None of the outlets in this file are among the 46 HQ outlets, so nothing was kept: ${left.map((x) => `${x.name} (${x.reason})`).join("; ")}.` : "The file was recognised, but no outlet or date could be read from it." });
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
          read.days = mine.length;
          for (const key of mine) {
            touched.add(key);
            const d = draft[key];
            d.files = d.files || [];
            if (!d.files.includes(f.name)) d.files.push(f.name);
          }
        }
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
    [fileNames, checklist, who, commit, cloudSave, saveChecklist, ensureRange],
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
      }
      indexRef.current.delete(key);
      refreshIndex();
      const next = { ...storeRef.current };
      delete next[key];
      storeRef.current = next;
      setStore(next);
      setCurD((d) => (curO && d && curO + "|" + d === key ? (datesFor(next, curO).slice(-1)[0] ?? null) : d));
      await loadRequests();
      toast.success(`Deleted ${label}`, { description: "Removed for everyone." });
    },
    [userId, curO, loadRequests, refreshIndex],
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
      setCloud(error ? "error" : "synced");
      if (error) {
        reportError(error, { what: "clear the saved data", dialog: true });
        return;
      }
    }
    toast.success("All data cleared");
  }, [refreshIndex]);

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
  const salesVer = useMemo(() => setRealSales(store), [store]);
  const value = useMemo<Ctx>(
    () => ({ load, salesVer, store, curO, curD, cur, setOutlet, setDate: setCurD, grnDocs, fileNames, cloud, status, progress, bounds, daysByOutlet, hidden, ensureRange, ranging: ranging > 0, handleFiles, loadSample, clearAll, openCode, setOpenCode, checklist, requests, deleteDay, requestDelete, rejectRequest }),
    [load, salesVer, store, curO, curD, cur, setOutlet, grnDocs, fileNames, cloud, status, progress, bounds, daysByOutlet, hidden, ensureRange, ranging, handleFiles, loadSample, clearAll, openCode, checklist, requests, deleteDay, requestDelete, rejectRequest],
  );
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}
