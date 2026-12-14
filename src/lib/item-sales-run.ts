// Reads and saves a list of Sales Details Reports, one after the other. With Supabase it saves; without it, it only reads and reports (a preview),
// so the same flow can be tried on port 3200 before anything is written. Gate 2 of ITEM_SALES_PLAN_TECHNICAL.md.

import * as XLSX from "xlsx";
import { ITEM_CATALOG_NAMES, ITEM_CATEGORY_BY_NAME } from "./item-catalog-names";
import { buildItemResolver } from "./item-canonical";
import { addBasketStats, blockFile, commitPairs, fetchCatalog, fetchFile, fetchOverlappingFiles, finishFile, itemDbOn, rebuildMonth, saveDay, stagePairs, startFile, type FileRecord } from "./item-sales-db";
import { chunkPairs, compareWithSaved, fmtRm, monthsOf, prepareItemFile, sha256Hex, type FileMeta, type ItemFileResult } from "./item-sales-upload";
import { describeError } from "./notify";

export type { ItemFileResult };
/** How far an upload is: `frac` is 0 to 1 over all the files (a file is worth the same, split into reading, saving its days and its pairs). */
export type ItemProgress = { stage: "reading" | "saving"; index: number; total: number; name: string; frac: number };
// Lets the screen draw the new progress before the next heavy step (reading a workbook blocks the page for a moment).
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export type ItemRun = { results: ItemFileResult[]; saved: boolean; note: string };

const blank = (name: string): ItemFileResult => ({ name, status: "failed", detail: "", days: 0, bills: 0, net: 0, leftOut: [], otherOutlets: [], dayIds: [] });

async function rowsOf(file: File): Promise<{ hash: string; rows: unknown[][] }> {
  const bytes = await file.arrayBuffer();
  const hash = await sha256Hex(bytes);
  const wb = XLSX.read(new Uint8Array(bytes), { type: "array", dense: true });
  return { hash, rows: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null }) as unknown[][] };
}

/** Do the files at hand one by one. `progress` is told which file is being read. */
export async function runItemUpload(files: File[], progress: (p: ItemProgress) => void): Promise<ItemRun> {
  const catalog = await fetchCatalog();
  const resolve = buildItemResolver(catalog?.names ?? ITEM_CATALOG_NAMES);
  const categoryOf = (name: string) => (catalog?.category ?? ITEM_CATEGORY_BY_NAME)[name] ?? "";
  const results: ItemFileResult[] = [];
  const months = new Set<string>();
  const seen: FileMeta[] = []; // the files of this run, compared with each other (the only comparison without Supabase)
  const hashes = new Set<string>();

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const total = files.length;
    const at = (stage: ItemProgress["stage"], part: number) => progress({ stage, index: i, total, name: file.name, frac: Math.min(1, (i + part) / total) });
    at("reading", 0.02);
    await tick();
    const r = blank(file.name);
    try {
      const { hash, rows } = await rowsOf(file);
      if (hashes.has(hash)) { results.push({ ...r, status: "already", detail: "The same file was chosen twice in this upload, so it was read once." }); continue; }
      hashes.add(hash);
      at("reading", 0.2);
      await tick();
      const p = prepareItemFile(rows, resolve, undefined, categoryOf);
      at("reading", 0.25);
      if (!p.ok) {
        results.push({ ...r, status: p.reason === "not-item-report" ? "not-item" : "blocked", detail: p.reason === "not-item-report" ? "This card takes Sales Details Reports (one line for each item on a bill). Drop other files on their own card." : p.message });
        continue;
      }
      const info = { ...r, days: p.days.length, bills: p.bills, net: p.net, leftOut: p.leftOut, otherOutlets: p.skipped.map((s) => s.name), dayIds: p.days.map((d) => `${d.key}|${d.date}`) };

      let others: FileMeta[] = seen;
      let existing: Awaited<ReturnType<typeof fetchFile>> = null;
      if (itemDbOn) {
        existing = await fetchFile(hash);
        if (existing?.status === "saved" && existing.pairsDone && existing.statsDone) { results.push({ ...info, status: "already", detail: "This file was saved before, so it was not added again." }); continue; }
        others = [...(await fetchOverlappingFiles(p.dateFrom, p.dateTo, hash)), ...seen];
      }
      const cmp = compareWithSaved(p.meta, others);
      const rec: FileRecord = { hash, name: file.name, platform: "pos", filters: p.filters, layout: p.layout, lines: p.lines, bills: p.bills, date_from: p.dateFrom, date_to: p.dateTo, days: p.meta };
      if (cmp.blocked) {
        if (itemDbOn) await blockFile(rec, cmp.blocked.message);
        results.push({ ...info, status: "blocked", detail: cmp.blocked.message });
        continue;
      }
      seen.push({ hash, name: file.name, days: p.meta });

      if (!itemDbOn) {
        results.push({ ...info, status: "preview", detail: `Read only, nothing was saved (Supabase is not connected). It would save ${p.days.length} outlet ${p.days.length === 1 ? "day" : "days"}, ${p.bills.toLocaleString("en")} bills, ${fmtRm(p.net)} net sales.${cmp.continued.size ? ` ${cmp.continued.size} bill${cmp.continued.size === 1 ? "" : "s"} continue from another file of this upload and are counted once.` : ""}` });
        continue;
      }

      if (existing?.status !== "saved") {
        await startFile(rec);
        for (let k = 0; k < p.days.length; k++) {
          const d = p.days[k];
          at("saving", 0.25 + 0.55 * (k / p.days.length));
          await saveDay({ file: hash, key: d.key, outlet: d.outlet, date: d.date, items: d.items, bills: d.bills, lines: d.lines, continued: cmp.continued.has(`${d.key}|${d.date}`) });
        }
        await finishFile(hash);
      }
      if (!existing?.pairsDone) {
        const chunks = chunkPairs(p.pairs);
        for (let c = 0; c < chunks.length; c++) {
          at("saving", 0.8 + 0.2 * (c / chunks.length));
          await stagePairs(hash, c, chunks[c].items, chunks[c].pairs);
        }
        await commitPairs(hash, p.pairs.bills);
      }
      await addBasketStats(hash, p.basket.items, p.basket.months);
      for (const m of monthsOf(p.days)) months.add(m);
      results.push({ ...info, status: "saved", detail: `Saved ${p.days.length} outlet ${p.days.length === 1 ? "day" : "days"}, ${p.bills.toLocaleString("en")} bills, ${fmtRm(p.net)} net sales.${cmp.continued.size ? ` ${cmp.continued.size} bill${cmp.continued.size === 1 ? "" : "s"} continue from another file and are counted once.` : ""}` });
    } catch (e) {
      const f = describeError(e, "read or save this file");
      console.error(file.name, e);
      results.push({ ...r, status: "failed", detail: `${f.title}. ${f.text}${f.detail ? ` (${f.detail})` : ""}` });
    }
  }
  let note = "";
  if (itemDbOn && months.size) {
    progress({ stage: "saving", index: files.length, total: files.length, name: "Monthly totals", frac: 1 });
    try {
      for (const m of months) await rebuildMonth(m);
    } catch (e) {
      const f = describeError(e, "rebuild the monthly totals");
      console.error("rebuild", e);
      note = `The files are saved, but the monthly totals were not rebuilt. ${f.text} ${f.detail ? `(${f.detail})` : ""}`;
    }
  }
  return { results, saved: itemDbOn && results.some((x) => x.status === "saved"), note };
}
