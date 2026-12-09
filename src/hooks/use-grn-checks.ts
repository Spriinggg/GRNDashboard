"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useData } from "@/components/data-provider";
import type { DateSpan } from "@/lib/date-span";
import { inSpan } from "@/lib/date-span";
import { HQ } from "@/lib/hq-outlets";
import { countGrnChecks, readGrnDaily, readGrnDates, readGrnPage, rebuildGrnChecks, type GrnSort } from "@/lib/grn-check-db";
import { grnCheckRows, isoOf, rollupDaily, type DailyRoll, type GrnRow, type GrnStatus } from "@/lib/grn-check";
import { reportError } from "@/lib/notify";

// What the GRN cross-check card shows. The fast way reads the grn_check table: a page of rows for the table and the counts for the charts,
// so a year of GRNs costs a few small requests. When the table is not there yet it works the old way, from the full days (slower), so the
// card never depends on the migration having been run.
export type GrnChecksParams = { span: DateSpan; outlet: string; status: GrnStatus | "all"; search: string; sort: GrnSort; page: number; size: number };

export type GrnChecks = {
  /** "table" is the fast read, "days" is worked out from the loaded days, null until the first read says which. */
  mode: "table" | "days" | null;
  /** Counts for each outlet and day in the dates, over every outlet. The charts draw these. */
  daily: DailyRoll[];
  /** The rows of the page asked for, after the outlet, status and search filters. */
  rows: GrnRow[];
  total: number;
  loading: boolean;
  /** How far a read is, for the robot: 0 to 1 (null when it is not known), and a line saying what is being read. Null when nothing is being read. */
  progress: { frac: number | null; line: string } | null;
  /** Every date the chosen outlet (or any outlet) had a GRN, whatever the dates asked for. The date picker shades these. */
  dates: Set<string>;
  /** The table is there, but nothing has been written to it yet, so the saved days have not been built. */
  needsBuild: boolean;
  build: (onProgress: (done: number, total: number) => void) => Promise<void>;
};

const matches = (r: GrnRow, p: GrnChecksParams) => {
  if (p.outlet && r.outlet_key !== p.outlet) return false;
  if (p.status !== "all" && r.status !== p.status) return false;
  const s = p.search.trim().toLowerCase();
  return !s || `${r.code} ${r.descr} ${r.grn_no}`.toLowerCase().includes(s);
};
const compare = (a: GrnRow, b: GrnRow, sort: GrnSort) => {
  const by = (x: string | number, y: string | number) => (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en", { numeric: true }));
  const key = sort?.key;
  const c =
    key === "outlet" ? by(a.outlet, b.outlet) : key === "grn" ? by(a.grn_no, b.grn_no) : key === "item" ? by(a.code, b.code) : key === "qty" ? by(a.qty, b.qty) : key === "date" ? by(a.date_iso, b.date_iso) : 0;
  if (key && c) return sort!.dir === "asc" ? c : -c;
  // Without a sort, the newest day first, then by outlet and GRN.
  return by(b.date_iso, a.date_iso) || by(a.outlet, b.outlet) || by(a.grn_no, b.grn_no) || by(a.id, b.id);
};

export function useGrnChecks(p: GrnChecksParams): GrnChecks {
  const { store, ensureRange, cloud, ranging } = useData();
  const [mode, setMode] = useState<GrnChecks["mode"]>(null);
  const [daily, setDaily] = useState<DailyRoll[]>([]);
  const [page, setPage] = useState<{ rows: GrnRow[]; total: number }>({ rows: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [dailyAt, setDailyAt] = useState<{ done: number; total: number } | null>(null);
  const [pageBusy, setPageBusy] = useState(false);
  const [needsBuild, setNeedsBuild] = useState(false);
  // A save from this device (an upload) writes new rows, so what is on screen is read again once it has finished.
  const [saves, setSaves] = useState(0);
  const lastCloud = useRef(cloud);
  useEffect(() => {
    if (lastCloud.current !== "saved" && cloud === "saved") setSaves((n) => n + 1);
    lastCloud.current = cloud;
  }, [cloud]);
  const [built, setBuilt] = useState(0);

  // The counts for the charts: they follow the dates only, so the outlet list and the charts do not shrink when a filter is set.
  const { from, to } = p.span;
  useEffect(() => {
    let live = true;
    setLoading(true);
    setDailyAt(null);
    void (async () => {
      try {
        const d = await readGrnDaily(from, to, (done, total) => live && setDailyAt({ done, total }));
        if (!live) return;
        if (d === null) {
          setMode("days");
          setNeedsBuild(false);
          return;
        }
        setMode("table");
        setDaily(d);
        setNeedsBuild(d.length === 0 ? (await countGrnChecks()) === 0 : false);
      } catch (e) {
        if (live) reportError(e, { what: "load the GRN checks" });
      } finally {
        if (live) {
          setLoading(false);
          setDailyAt(null);
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [from, to, saves, built]);

  // The rows of the table, one page at a time.
  const { outlet, status, search, sort, page: pageNo, size } = p;
  useEffect(() => {
    if (mode !== "table") return;
    let live = true;
    setPageBusy(true);
    void (async () => {
      try {
        const r = await readGrnPage({ from, to, outlet, status, q: search, sort, page: pageNo, size });
        if (live && r) setPage(r);
      } catch (e) {
        if (live) reportError(e, { what: "load the GRN checks" });
      } finally {
        if (live) setPageBusy(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [mode, from, to, outlet, status, search, sort, pageNo, size, saves, built]);

  // The dates with a GRN, for the date picker. They follow the outlet and not the dates, so the picker can show them in every month.
  const [dateSet, setDateSet] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (mode !== "table") return;
    let live = true;
    readGrnDates(outlet)
      .then((s) => live && s && setDateSet(s))
      .catch((e) => console.error("grn dates", e)); // only shading in a picker, so no message
    return () => {
      live = false;
    };
  }, [mode, outlet, saves, built]);

  // The old way: the full days of these dates, and the rows worked out from them.
  useEffect(() => {
    if (mode === "days") void ensureRange({ from, to });
  }, [mode, from, to, ensureRange]);
  const fallback = useMemo(() => {
    if (mode !== "days") return [];
    const out: GrnRow[] = [];
    for (const [id, d] of Object.entries(store)) {
      if ((!d.grns?.length && !d.mv) || !HQ.isHqKey(d.ok)) continue;
      out.push(...grnCheckRows(id, d).filter((r) => r.date_iso && inSpan(r.date_iso, { from, to })));
    }
    return out;
  }, [mode, store, from, to]);
  const fallbackDaily = useMemo(() => rollupDaily(fallback), [fallback]);
  // Without the table only the days that are loaded are known, so only those are shaded.
  const fallbackDates = useMemo(() => {
    const s = new Set<string>();
    if (mode !== "days") return s;
    for (const d of Object.values(store)) {
      const iso = isoOf(d.date);
      if (iso && d.grns?.length && HQ.isHqKey(d.ok) && (!outlet || d.ok === outlet)) s.add(iso);
    }
    return s;
  }, [mode, store, outlet]);
  const fallbackPage = useMemo(() => {
    if (mode !== "days") return { rows: [] as GrnRow[], total: 0 };
    const rows = fallback.filter((r) => matches(r, { outlet, status, search, sort, page: pageNo, size, span: { from, to } })).sort((a, b) => compare(a, b, sort));
    return { rows: rows.slice((pageNo - 1) * size, pageNo * size), total: rows.length };
  }, [mode, fallback, outlet, status, search, sort, pageNo, size, from, to]);

  const build = useCallback(
    async (onProgress: (done: number, total: number) => void) => {
      await rebuildGrnChecks(onProgress);
      setBuilt((n) => n + 1);
    },
    [],
  );

  // How far the read is. The counts for the charts are about 85 percent of it and the page of rows the rest. Without the table the full days are
  // read instead, and how far that is is not known.
  const n = (x: number) => x.toLocaleString("en");
  const tableProgress: GrnChecks["progress"] =
    loading || pageBusy
      ? {
          frac: dailyAt && dailyAt.total ? Math.min(1, (dailyAt.done / dailyAt.total) * 0.85 + (pageBusy ? 0 : 0.15)) : loading ? 0.02 : 0.85,
          line: dailyAt && dailyAt.total ? `${n(dailyAt.done)} of ${n(dailyAt.total)} outlet days` : "Reading the GRN checks",
        }
      : null;

  return mode === "days"
    ? { mode, daily: fallbackDaily, rows: fallbackPage.rows, total: fallbackPage.total, loading: false, progress: ranging ? { frac: null, line: "Reading the saved days" } : null, dates: fallbackDates, needsBuild: false, build }
    : { mode, daily, rows: page.rows, total: page.total, loading, progress: tableProgress, dates: dateSet, needsBuild, build };
}
