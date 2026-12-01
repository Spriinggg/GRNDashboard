// Reads a Grab, Shopee or App export and works out each outlet's figures for each day, exactly (decimal strings, never floats).
// Ported from the P&L dashboard (salesImportParser.ts, parsePlatformFile, parser 2026-10-21.2) and adapted: it returns the totals per
// outlet and day straight away instead of staging every row for a review step, and it works out the reporting month from the file.
// Every row is, in order: classified by its adapter, matched to an outlet, dated, then calculated. Only rows that pass all four
// carry money. The formulas live in platform-adapters.ts and follow PARSER-CALCULATION-PLAN.md of the P&L dashboard.
import type * as XLSXTypes from "xlsx";
import { addAmounts, amount, AMOUNT_ABSENT, AMOUNT_UNKNOWN, readMoneyCell, type Amount, type Decimal } from "./decimal";
import { buildOutletResolver, defaultOutletResolver, type MappedPlatform, type OutletResolver } from "./outlet-directory";
import { PLATFORM_ADAPTERS, type Calculated, type Classification, type RowReader } from "./platform-adapters";
import { isFoodpandaStatement, parseFoodpandaStatement } from "./foodpanda-statement";
import { MONEY_KEYS, type ImportDiagnostics, type MoneyKey, type ParseIssue, type RowClass } from "./platform-types";

export { buildOutletResolver, defaultOutletResolver };
export const PARSER_VERSION = "2026-12-01.2";

export type Sheet = { name: string; rows: unknown[][] };

/** Orders and net sales in one hour of the day, keyed "0" to "23". Only a file whose date column carries a time of day has these. */
export type PlatformHours = Record<string, { records: number; netSales: Decimal | null }>;
/** One outlet on one day. amounts: a stated figure, or null when the source never stated it (never RM 0). */
export type PlatformDay = { outlet: string; date: string; records: number; amounts: Record<MoneyKey, Decimal | null>; hours?: PlatformHours };

// Grab ("Created On"), Shopee ("Complete Time") and the FoodPanda order export ("Order received at") name a time of day. The FoodPanda
// financial document, the POS listing and the App file do not (the App's "Order Date" has not been seen with a time).
const HOURLY: readonly string[] = ["Grab", "Shopee", "FoodPanda"];

/** The time of day written in a date cell as { hour, midnight }, or null when the cell has no time. A date-only cell is read as 00:00. */
export function timeOfDay(value: unknown): { hour: number; midnight: boolean } | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return { hour: value.getHours(), midnight: value.getHours() === 0 && value.getMinutes() === 0 };
  if (typeof value !== "string") return null;
  const m = value.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  if (m[3]) hour = (hour % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  if (hour > 23 || minute > 59) return null;
  return { hour, midnight: hour === 0 && minute === 0 };
}

export interface PlatformParse {
  platform: MappedPlatform;
  sheetName: string;
  headerRowNumber: number;
  parserVersion: string;
  /** YYYY-MM the rows were kept to. */
  month: string;
  daily: PlatformDay[];
  issues: ParseIssue[];
  diagnostics: ImportDiagnostics;
  /** Which FoodPanda format this is: the order export (has times) or the financial document (has tax and fees). Not set for the others. */
  source?: "orders" | "statement";
}

const HEADER_SEARCH_DEPTH = 50;
const MONTH_ABBREVIATIONS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const isoLocalDate = (v: Date) => `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;

/** A calendar date as YYYY-MM-DD, or null. Day first, as every Malaysian export writes it (30/9/2026). */
export function isoDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return isoLocalDate(value);
  if (typeof value !== "string") return null;
  const match = value.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (match) return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  const named = value.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/);
  if (named) {
    const month = MONTH_ABBREVIATIONS.indexOf(named[2].toLowerCase()) + 1;
    if (month > 0) return `${named[3]}-${String(month).padStart(2, "0")}-${named[1].padStart(2, "0")}`;
  }
  // "Tue Sep 01 2026 00:00:00 GMT+0800": read the calendar date as written so the machine's time zone cannot move it a day.
  const js = value.match(/(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})/);
  if (js) {
    const month = MONTH_ABBREVIATIONS.indexOf(js[1].toLowerCase()) + 1;
    if (month > 0) return `${js[3]}-${String(month).padStart(2, "0")}-${js[2].padStart(2, "0")}`;
  }
  // 2026-09-30 or 2026-09-30 14:03:11, written year first.
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : isoLocalDate(parsed);
}

/**
 * SheetJS turns an Excel serial into a date through the 1899 local-time offset, and Kuala Lumpur's offset then was not a whole minute,
 * so a cell holding 1 Sep 2026 00:00 comes back as 31 Aug 23:59:35. Read with cellDates false and cellNF true, then call this: each
 * numeric cell with a date format is rebuilt from the exact calendar fields of its serial (no time zone arithmetic).
 */
export function restoreExactDates(XLSX: typeof XLSXTypes, workbook: XLSXTypes.WorkBook): void {
  const SSF = XLSX.SSF ?? (XLSX as unknown as { default: typeof XLSXTypes }).default.SSF;
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    for (const address of Object.keys(sheet)) {
      if (address.startsWith("!")) continue;
      const cell = sheet[address] as XLSXTypes.CellObject;
      if (cell.t !== "n" || typeof cell.v !== "number" || !cell.z || !SSF.is_date(cell.z)) continue;
      const p = SSF.parse_date_code(cell.v);
      if (!p) continue;
      cell.t = "d";
      cell.v = new Date(p.y, p.m - 1, p.d, p.H, p.M, Math.floor(p.S));
    }
  }
}

/** Every sheet of a file as rows. A CSV is read as text: SheetJS would otherwise guess month-first dates (Grab's 12/9/2026 as 9 December). */
export function readSheets(XLSX: typeof XLSXTypes, data: ArrayBuffer | Uint8Array, csv: boolean): Sheet[] {
  const workbook = XLSX.read(data instanceof Uint8Array ? data : new Uint8Array(data), { type: "array", cellDates: false, cellNF: true, raw: csv });
  restoreExactDates(XLSX, workbook);
  return workbook.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: null, raw: true }) }));
}

const headerIndexOf = (sheet: Sheet, columns: readonly string[]) => sheet.rows.slice(0, HEADER_SEARCH_DEPTH).findIndex((row) => columns.every((c) => row.map((x) => String(x ?? "").trim()).includes(c)));

/** Which platform a file is, by the columns it carries (never by its name), or null. */
export function detectPlatform(sheets: Sheet[]): MappedPlatform | null {
  if (isFoodpandaStatement(sheets)) return "FoodPanda"; // the financial document: Appendix A (orders) and Appendix B (fees)
  for (const platform of Object.keys(PLATFORM_ADAPTERS) as MappedPlatform[]) {
    if (sheets.some((s) => headerIndexOf(s, PLATFORM_ADAPTERS[platform].profile.headerColumns) >= 0)) return platform;
  }
  return null;
}

const rawBlank = (row: unknown[]) => row.every((v) => v === null || v === "");

const describeOutsideMonths = (months: Map<string, { rows: number; netSales: Amount }>) =>
  [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, { rows, netSales }]) => {
    const net = netSales.kind === "value" ? `RM ${Number(netSales.value).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "unknown";
    return `${month}: ${rows.toLocaleString()} row${rows === 1 ? "" : "s"}, net sales ${net}`;
  }).join("; ");

/** @param reportingMonth YYYY-MM. When left out, the month most of the file belongs to is used (by the export-period date where the platform has one). */
export function parsePlatformSheets(sheets: Sheet[], platform: MappedPlatform, resolve: OutletResolver = defaultOutletResolver, reportingMonth?: string): PlatformParse {
  if (platform === "FoodPanda" && isFoodpandaStatement(sheets)) return { ...parseFoodpandaStatement(sheets, resolve, PARSER_VERSION, reportingMonth), source: "statement" };
  const adapter = PLATFORM_ADAPTERS[platform];
  const { profile } = adapter;
  const sheet = sheets.find((s) => headerIndexOf(s, profile.headerColumns) >= 0);
  if (!sheet) throw new Error(`No header row found in the first ${HEADER_SEARCH_DEPTH} rows of any sheet. A ${platform} file needs the columns: ${profile.headerColumns.join(", ")}.`);
  const headerIndex = headerIndexOf(sheet, profile.headerColumns);
  const { rows } = sheet;
  const header = rows[headerIndex].map((v) => String(v ?? "").trim());
  const missing = profile.requiredColumns.filter((c) => !header.includes(c));
  if (missing.length) {
    throw new Error(`This ${platform} file has no ${missing.map((c) => `"${c}"`).join(", ")} column${missing.length === 1 ? "" : "s"}. Every ${platform} formula column is required and no column position is guessed. Nothing was read.`);
  }
  const at = (row: unknown[], column: string) => {
    const index = header.indexOf(column);
    return index < 0 ? undefined : row[index];
  };

  // The reporting month: the one most rows belong to.
  let month = reportingMonth ?? "";
  if (!month) {
    const counts = new Map<string, number>();
    for (let i = headerIndex + 1; i < rows.length; i++) {
      if (rawBlank(rows[i])) continue;
      const d = (profile.exportPeriodDate ? isoDate(at(rows[i], profile.exportPeriodDate)) : null) ?? isoDate(at(rows[i], profile.dateColumn));
      if (d) counts.set(d.slice(0, 7), (counts.get(d.slice(0, 7)) ?? 0) + 1);
    }
    month = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    if (!month) throw new Error(`No usable date was found in "${profile.dateColumn}", so the month of this ${platform} file could not be worked out.`);
  }
  const inMonth = (value: string | null) => Boolean(value?.startsWith(`${month}-`));

  const issues: ParseIssue[] = [];
  const diagnostics: ImportDiagnostics = { financial: 0, cancelled: 0, held: 0, excluded: 0, unmapped: 0, out_of_period: 0, blank: 0 };
  const calculated: Calculated[] = [];
  const classified: Classification[] = [];
  const invalidCells = new Map<string, { count: number; firstRow: number; raw: unknown }>();
  const outsideMonths = new Map<string, { rows: number; netSales: Amount }>();
  const storeFindings = new Map<string, { status: string; reason: string; rows: number }>();
  const carriedIn = new Map<string, number>();
  let missingKeyRows = 0;
  let alternativeDateMoves = 0;
  type Group = { outlet: string; date: string; records: number; sums: Partial<Record<MoneyKey, Amount>>; hours: Map<number, { records: number; net: Amount }> };
  const groups = new Map<string, Group>();
  // A file whose times are all 00:00 holds dates only, so its hours would all be false and are dropped.
  const hourly = HOURLY.includes(platform);
  let timedRows = 0;

  // trackInvalid is off for rows outside the month: they are summarised, not imported, so an unreadable cell there must not block this file.
  const reader = (row: unknown[], rowNumber: number, trackInvalid = true): RowReader => ({
    has: (column) => header.includes(column),
    text: (column) => {
      const value = at(row, column);
      if (value === null || value === undefined) return null;
      const text = String(value).trim();
      return text ? text : null;
    },
    money: (column) => {
      const cell = readMoneyCell(at(row, column));
      if (cell.state === "value") return amount(cell.value);
      if (cell.state === "invalid" && trackInvalid) {
        const current = invalidCells.get(column);
        if (current) current.count++;
        else invalidCells.set(column, { count: 1, firstRow: rowNumber, raw: cell.raw });
      }
      return AMOUNT_UNKNOWN; // blank or malformed: the amount applies here but is not known
    },
  });
  const hasKey = (row: unknown[]) => profile.identityColumns.every((c) => {
    const v = at(row, c);
    return v !== null && v !== undefined && String(v).trim() !== "";
  });

  rows.forEach((row, index) => {
    if (index <= headerIndex) return;
    const rowNumber = index + 1;
    const count = (c: RowClass) => void diagnostics[c]++;
    if (rawBlank(row)) return count("blank");
    const read = reader(row, rowNumber);

    // 1. Classify before calculating anything.
    const classification = adapter.classify(read);
    classified.push(classification);
    if (classification.rowClass !== "financial") return count(classification.rowClass);

    // 2. Outlet identity through the mapping only.
    const cell = at(row, profile.outletColumn);
    const storeName = cell === null || cell === undefined ? null : String(cell);
    const outlet = resolve(platform, storeName);
    if (outlet.status !== "mapped") {
      const name = storeName?.trim() || "(blank)";
      const finding = storeFindings.get(name) ?? { status: outlet.status, reason: outlet.reason, rows: 0 };
      finding.rows++;
      storeFindings.set(name, finding);
      return count(outlet.status === "excluded" ? "excluded" : "unmapped");
    }

    // 3. The reporting date. A row this month's export carries only because of its export-period date belongs to this month.
    const recorded = isoDate(at(row, profile.dateColumn));
    if (!recorded) return count("held");
    const exportDate = profile.exportPeriodDate ? isoDate(at(row, profile.exportPeriodDate)) : null;
    const carried = !inMonth(recorded) && inMonth(exportDate);
    const date = carried ? (exportDate as string) : recorded;
    if (carried) carriedIn.set(recorded.slice(0, 7), (carriedIn.get(recorded.slice(0, 7)) ?? 0) + 1);
    if (profile.unconfirmedAlternativeDate) {
      const alternative = isoDate(at(row, profile.unconfirmedAlternativeDate));
      if (alternative && inMonth(date) !== inMonth(alternative)) alternativeDateMoves++;
    }
    if (!inMonth(date)) {
      const m = date.slice(0, 7);
      const { money } = adapter.calculate(reader(row, rowNumber, false), classification.kind);
      const tally = outsideMonths.get(m) ?? { rows: 0, netSales: amount("0") };
      tally.rows++;
      if (money.netSales) tally.netSales = addAmounts(tally.netSales, money.netSales);
      outsideMonths.set(m, tally);
      return count("out_of_period");
    }

    // 4. Calculate, then add into the outlet's day.
    const result = adapter.calculate(read, classification.kind);
    calculated.push(result);
    count("financial");
    if (!hasKey(row)) missingKeyRows++;
    const gk = `${outlet.grnName}\u0000${date}`;
    const g: Group = groups.get(gk) ?? { outlet: outlet.grnName, date, records: 0, sums: {}, hours: new Map() };
    g.records++;
    for (const key of MONEY_KEYS) g.sums[key] = addAmounts(g.sums[key] ?? AMOUNT_ABSENT, result.money[key] ?? AMOUNT_ABSENT);
    if (hourly) {
      const t = timeOfDay(at(row, profile.dateColumn));
      if (t) {
        if (!t.midnight) timedRows++;
        const h = g.hours.get(t.hour) ?? { records: 0, net: AMOUNT_ABSENT };
        h.records++;
        h.net = addAmounts(h.net, result.money.netSales ?? AMOUNT_ABSENT);
        g.hours.set(t.hour, h);
      }
    }
    groups.set(gk, g);
  });

  for (const [column, { count, firstRow, raw }] of invalidCells) {
    issues.push({ severity: "error", code: "invalid_money_cell", message: `${count.toLocaleString()} row${count === 1 ? "" : "s"} hold an unreadable "${column}" amount (first at row ${firstRow}: "${String(raw)}"). It is counted as unknown, never RM 0, so correct the source before relying on these totals.`, plain: `${count.toLocaleString()} row${count === 1 ? " has" : "s have"} an amount that could not be read. Please check the file before using these totals.` });
  }
  const unresolved = [...storeFindings.entries()].filter(([, f]) => f.status !== "excluded");
  if (unresolved.length) {
    issues.push({ severity: "warning", code: "unmapped_store", message: `${unresolved.length} ${platform} store name${unresolved.length === 1 ? "" : "s"} did not match an outlet and ${unresolved.length === 1 ? "is" : "are"} left out of the totals: ${unresolved.map(([n, f]) => `${n} (${f.rows.toLocaleString()} rows: ${f.reason})`).join("; ")}.`, plain: `${unresolved.length === 1 ? "1 store was" : `${unresolved.length} stores were`} not recognised and left out: ${unresolved.slice(0, 4).map(([n]) => n).join(", ")}${unresolved.length > 4 ? ` and ${unresolved.length - 4} more` : ""}. Ask the admin to add ${unresolved.length === 1 ? "it" : "them"} to the outlet list.` });
  }
  const excluded = [...storeFindings.entries()].filter(([, f]) => f.status === "excluded");
  if (excluded.length) {
    issues.push({ severity: "info", code: "excluded_store", message: `${excluded.length} ${platform} store${excluded.length === 1 ? " is" : "s are"} excluded by the Outlet Mapping file: ${excluded.map(([n, f]) => `${n} (${f.rows.toLocaleString()} rows)`).join("; ")}.` });
  }
  if (profile.unconfirmedAlternativeDate) {
    issues.push({ severity: "warning", code: "date_basis_unconfirmed", message: `${platform} rows are dated by "${profile.dateColumn}". ${alternativeDateMoves.toLocaleString()} matched rows would move into or out of ${month} if "${profile.unconfirmedAlternativeDate}" were used instead.`, plain: "" }); // a Finance decision, nothing for the person uploading to act on
  }
  if (carriedIn.size) {
    const total = [...carriedIn.values()].reduce((s, c) => s + c, 0);
    issues.push({ severity: "info", code: "export_period_carry_in", message: `${total.toLocaleString()} matched rows were created in ${[...carriedIn.keys()].sort().join(", ")} but completed in ${month} ("${profile.exportPeriodDate}"). ${platform}'s export carries them only in this month, so they count here, dated by "${profile.exportPeriodDate}".` });
  }
  if (diagnostics.out_of_period) {
    issues.push({ severity: "warning", code: "out_of_period_row", message: `${diagnostics.out_of_period.toLocaleString()} matched rows are dated outside ${month} and are left out: ${describeOutsideMonths(outsideMonths)}. They count in no month until the file for their own month is uploaded.`, plain: `${diagnostics.out_of_period.toLocaleString()} rows belong to other months and were left out. Upload the file for that month to include them.` });
  }
  if (missingKeyRows) {
    issues.push({ severity: "error", code: "blank_source_record_key", message: `${missingKeyRows.toLocaleString()} counted rows have a blank ${profile.identityColumns.join(" / ")}, so they cannot be told apart from a duplicate. Ask for an export that identifies every sale.`, plain: `${missingKeyRows.toLocaleString()} rows have no order ID, so duplicates cannot be checked. Ask for a complete export.` });
  }
  issues.push(...adapter.summarize(calculated, classified));
  issues.push({ severity: "info", code: "row_classification", message: `${platform} rows: ${diagnostics.financial.toLocaleString()} counted, ${diagnostics.cancelled.toLocaleString()} cancelled, ${diagnostics.held.toLocaleString()} held, ${diagnostics.excluded.toLocaleString()} excluded, ${diagnostics.unmapped.toLocaleString()} unmatched, ${diagnostics.out_of_period.toLocaleString()} out of period, ${diagnostics.blank.toLocaleString()} blank.` });

  const daily: PlatformDay[] = [...groups.values()]
    .sort((a, b) => a.outlet.localeCompare(b.outlet) || a.date.localeCompare(b.date))
    .map((g) => ({
      outlet: g.outlet, date: g.date, records: g.records,
      amounts: Object.fromEntries(MONEY_KEYS.map((k) => { const t = g.sums[k] ?? AMOUNT_ABSENT; return [k, t.kind === "value" ? t.value : null]; })) as Record<MoneyKey, Decimal | null>,
      ...(timedRows > 0 && g.hours.size
        ? { hours: Object.fromEntries([...g.hours.entries()].sort((a, b) => a[0] - b[0]).map(([h, v]) => [String(h), { records: v.records, netSales: v.net.kind === "value" ? v.net.value : null }])) as PlatformHours }
        : {}),
    }));
  return { platform, sheetName: sheet.name, headerRowNumber: headerIndex + 1, parserVersion: PARSER_VERSION, month, daily, issues, diagnostics, ...(platform === "FoodPanda" ? { source: "orders" as const } : {}) };
}
