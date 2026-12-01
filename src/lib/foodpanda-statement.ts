// Reads the FoodPanda financial document (financialDocument_<vendor>_<date>.xlsx): a SUMMARY sheet with one row per daily invoice, an
// "Appendix A" with every order line and an "Appendix B" with the fee lines. The formulas follow the approved sales calculation script
// (calculations.py, calculate_foodpanda) so the figures can be compared with it directly:
//   gross      = Products Value Paid By Customer
//   discount   = Voucher + Discount + Pandabox Voucher + Delivery Fee Discount, each paid by the vendor
//   net        = gross - discount
//   commission = foodpanda Commission + SST on foodpanda commission
//   tax        = SST On Restaurant Revenue (6%)
//   payout     = the invoice Balance Amount (order payables plus the fees of Appendix B)
// Appendix B fee lines are charged on the invoice they sit on, with the SST of their own "Subject to VAT rate" added:
// Keywords, Premium Placement (CPC) and Display Ads are advertising, Platform (Performance) Fee is a platform fee, and
// "Cancellation orders & adjusment invoice" is an adjustment. Any other category is reported and left out, never guessed.
// Like the script, a cancelled order and a reversal line are kept as they stand: a reversal carries negative values and nets itself.
import {
  addAmounts, amount, AMOUNT_ABSENT, AMOUNT_UNKNOWN, readMoneyCell, subtractAmounts, rateAmount,
  type Amount, type Decimal,
} from "./decimal";
import type { OutletResolver } from "./outlet-directory";
import { MONEY_KEYS, type ImportDiagnostics, type MoneyKey, type ParseIssue } from "./platform-types";
import type { PlatformDay, PlatformParse, Sheet } from "./platform-import";

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

const ADVERTISING = new Set(["keywords", "premium placement (cpc)", "display ads"]);
const PLATFORM_FEE = new Set(["platform fee", "platform performance fee"]);
const ADJUSTMENT = "cancellation orders & adjusment invoice";

/** Finds a sheet by name and its header row (the first row that carries every required column). */
function table(sheets: Sheet[], name: string, required: string[]) {
  const sheet = sheets.find((s) => norm(s.name) === norm(name));
  if (!sheet) return null;
  const headerIndex = sheet.rows.slice(0, 20).findIndex((row) => required.every((c) => row.some((x) => text(x) === c)));
  if (headerIndex < 0) return null;
  const header = sheet.rows[headerIndex].map(text);
  const rows = sheet.rows.slice(headerIndex + 1).filter((row) => !row.every((v) => v === null || v === ""));
  const at = (row: unknown[], column: string) => { const i = header.indexOf(column); return i < 0 ? undefined : row[i]; };
  return { sheet, header, rows, at };
}

const A_COLUMNS = ["Invoice Number", "Outlet Name", "Order Code", "Order Date", "Products Value Paid By Customer"];
const B_COLUMNS = ["Invoice Number", "Category", "Description", "Net Total"];

/** True when a workbook has the FoodPanda financial document layout. */
export const isFoodpandaStatement = (sheets: Sheet[]) => table(sheets, "Appendix A", A_COLUMNS) !== null && table(sheets, "Appendix B", B_COLUMNS) !== null;

/**
 * A calendar date as YYYY-MM-DD. The statement stores each day as midnight Kuala Lumpur time written in UTC: the cell reads
 * 28 October 16:00 for 29 October. readSheets gives that wall clock back as a Date, and the text form is "2026-10-28T16:00:00.000Z".
 * Both are read by adding the 8 hours; reading them as written would move every day back by one.
 */
export function statementDate(value: unknown): string | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const wall = Date.UTC(value.getFullYear(), value.getMonth(), value.getDate(), value.getHours(), value.getMinutes(), value.getSeconds());
    return new Date(wall + 8 * 3600_000).toISOString().slice(0, 10);
  }
  if (typeof value !== "string") return null;
  const utc = value.trim().match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z$/);
  if (utc) return new Date(new Date(value).getTime() + 8 * 3600_000).toISOString().slice(0, 10);
  return value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/)?.slice(1, 4).join("-") ?? null;
}

type Group = { outlet: string; date: string; records: number; sums: Partial<Record<MoneyKey, Amount>> };

export function parseFoodpandaStatement(sheets: Sheet[], resolve: OutletResolver, version: string, reportingMonth?: string): PlatformParse {
  const A = table(sheets, "Appendix A", A_COLUMNS);
  const B = table(sheets, "Appendix B", B_COLUMNS);
  if (!A || !B) throw new Error('This FoodPanda file needs the sheets "Appendix A" and "Appendix B" with their order and fee columns. Nothing was read.');
  const S = table(sheets, "SUMMARY", ["Invoice No", "Outlet Name", "Balance Amount", "Invoice from"]);
  const needed = ["Voucher Paid By Vendor", "Discount Paid By Vendor", "Pandabox Voucher Paid By Vendor", "Delivery Fee Discount Paid By Vendor", "foodpanda Commission", "SST on foodpanda commission", "SST On Restaurant Revenue", "Payable Amount"];
  const missing = needed.filter((c) => !A.header.includes(c));
  if (missing.length) throw new Error(`This FoodPanda file has no ${missing.map((c) => `"${c}"`).join(", ")} column${missing.length === 1 ? "" : "s"} in Appendix A. Every formula column is required and no column position is guessed. Nothing was read.`);

  const issues: ParseIssue[] = [];
  const diagnostics: ImportDiagnostics = { financial: 0, cancelled: 0, held: 0, excluded: 0, unmapped: 0, out_of_period: 0, blank: 0 };
  const invalidCells = new Map<string, { count: number; firstRow: number; raw: unknown }>();
  const storeFindings = new Map<string, { status: string; reason: string; rows: number }>();
  const groups = new Map<string, Group>();

  // Which outlet and day each invoice belongs to. The SUMMARY is the source; Appendix A fills what it does not list.
  const invoices = new Map<string, { outletName: string; date: string | null; balance: Amount }>();
  for (const row of S?.rows ?? []) {
    const no = text(S!.at(row, "Invoice No"));
    if (!no) continue;
    const cell = readMoneyCell(S!.at(row, "Balance Amount"));
    invoices.set(no, { outletName: text(S!.at(row, "Outlet Name")), date: statementDate(S!.at(row, "Invoice from")), balance: cell.state === "value" ? amount(cell.value) : AMOUNT_UNKNOWN });
  }

  // Month: the one most order lines belong to, unless the caller gave it.
  let month = reportingMonth ?? "";
  if (!month) {
    const counts = new Map<string, number>();
    for (const row of A.rows) { const d = statementDate(A.at(row, "Order Date")); if (d) counts.set(d.slice(0, 7), (counts.get(d.slice(0, 7)) ?? 0) + 1); }
    month = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    if (!month) throw new Error('No usable date was found in "Order Date", so the month of this FoodPanda file could not be worked out.');
  }
  const inMonth = (d: string | null) => Boolean(d?.startsWith(`${month}-`));

  const money = (row: unknown[], source: typeof A, column: string, rowNumber: number): Amount => {
    const cell = readMoneyCell(source.at(row, column));
    if (cell.state === "value") return amount(cell.value);
    if (cell.state === "blank") return amount("0"); // the statement leaves a not-applicable amount blank, as the script's dec() reads it
    const current = invalidCells.get(column);
    if (current) current.count++; else invalidCells.set(column, { count: 1, firstRow: rowNumber, raw: cell.raw });
    return AMOUNT_UNKNOWN;
  };

  const groupOf = (outlet: string, date: string) => {
    const key = `${outlet}\u0000${date}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { outlet, date, records: 0, sums: {} }));
    return g;
  };
  const add = (g: Group, key: MoneyKey, value: Amount) => { g.sums[key] = addAmounts(g.sums[key] ?? AMOUNT_ABSENT, value); };
  const resolveOutlet = (storeName: string) => {
    const outlet = resolve("FoodPanda", storeName);
    if (outlet.status !== "mapped") {
      const name = storeName || "(blank)";
      const finding = storeFindings.get(name) ?? { status: outlet.status, reason: outlet.reason, rows: 0 };
      finding.rows++;
      storeFindings.set(name, finding);
    }
    return outlet;
  };

  // Appendix A: every order line counts, cancelled and reversal lines included.
  const payableByInvoice = new Map<string, Amount>();
  let cancelledLines = 0;
  A.rows.forEach((row, i) => {
    const rowNumber = i + 1;
    const invoiceNo = text(A.at(row, "Invoice Number"));
    const invoiceOutlet = invoices.get(invoiceNo)?.outletName;
    if (!invoiceOutlet) invoices.set(invoiceNo, { outletName: text(A.at(row, "Outlet Name")), date: statementDate(A.at(row, "Order Date")), balance: AMOUNT_UNKNOWN });
    const payable = money(row, A, "Payable Amount", rowNumber);
    payableByInvoice.set(invoiceNo, addAmounts(payableByInvoice.get(invoiceNo) ?? AMOUNT_ABSENT, payable));

    const outlet = resolveOutlet(text(A.at(row, "Outlet Name")));
    if (outlet.status !== "mapped") { diagnostics[outlet.status === "excluded" ? "excluded" : "unmapped"]++; return; }
    const date = statementDate(A.at(row, "Order Date"));
    if (!date) { diagnostics.held++; return; }
    if (!inMonth(date)) { diagnostics.out_of_period++; return; }

    const gross = money(row, A, "Products Value Paid By Customer", rowNumber);
    const discount = addAmounts(
      money(row, A, "Voucher Paid By Vendor", rowNumber), money(row, A, "Discount Paid By Vendor", rowNumber),
      money(row, A, "Pandabox Voucher Paid By Vendor", rowNumber), money(row, A, "Delivery Fee Discount Paid By Vendor", rowNumber),
    );
    const g = groupOf(outlet.grnName, date);
    g.records++;
    add(g, "grossSales", gross);
    add(g, "discount", discount);
    add(g, "netSales", subtractAmounts(gross, discount));
    add(g, "commission", addAmounts(money(row, A, "foodpanda Commission", rowNumber), money(row, A, "SST on foodpanda commission", rowNumber)));
    add(g, "tax", money(row, A, "SST On Restaurant Revenue", rowNumber));
    diagnostics.financial++;
    if (norm(A.at(row, "Customer Cancelled")) === "y") cancelledLines++;
  });

  // Appendix B: fee lines, once each (the same line can sit in an invoice file and in the month-end export).
  const seen = new Set<string>();
  const unknownCategories = new Map<string, number>();
  const feeWithTax = (net: Amount, rate: Amount): Amount => {
    if (net.kind !== "value" || rate.kind !== "value") return AMOUNT_UNKNOWN;
    const thousandths = BigInt(Math.round(Number(rate.value) * 1000));
    return addAmounts(net, rateAmount(net, thousandths, 100000n));
  };
  B.rows.forEach((row, i) => {
    const rowNumber = i + 1;
    const invoiceNo = text(B.at(row, "Invoice Number"));
    const category = norm(B.at(row, "Category"));
    const net = money(row, B, "Net Total", rowNumber);
    const key = [invoiceNo, text(B.at(row, "Invoice Date")), text(B.at(row, "Vendor Code")).toLowerCase(), category, norm(B.at(row, "Description")), net.kind === "value" ? net.value : "?"].join("\u0000");
    if (invoiceNo && seen.has(key)) return;
    if (invoiceNo) seen.add(key);
    const target = ADVERTISING.has(category) ? "advertisingSpend" : PLATFORM_FEE.has(category) ? "platformFees" : category === ADJUSTMENT ? "adjustments" : null;
    if (!target) { unknownCategories.set(text(B.at(row, "Category")) || "(blank)", (unknownCategories.get(text(B.at(row, "Category")) || "(blank)") ?? 0) + 1); return; }
    const invoice = invoices.get(invoiceNo);
    const outlet = invoice ? resolveOutlet(invoice.outletName) : null;
    if (!invoice || !outlet || outlet.status !== "mapped" || !invoice.date) return;
    if (!inMonth(invoice.date)) return;
    const rateCell = readMoneyCell(B.at(row, "Subject to VAT rate"));
    const rate = rateCell.state === "value" ? amount(rateCell.value) : amount("0");
    add(groupOf(outlet.grnName, invoice.date), target, feeWithTax(net, rate));
  });

  // Payout: the Balance Amount of each invoice, on the day of the invoice.
  // Only invoices the SUMMARY lists carry a balance; an invoice known from Appendix A alone has none, so it adds no payout.
  const summarised = new Set((S?.rows ?? []).map((row) => text(S!.at(row, "Invoice No"))));
  for (const [no, invoice] of invoices) {
    if (!summarised.has(no) || !invoice.date || !inMonth(invoice.date)) continue;
    const outlet = resolve("FoodPanda", invoice.outletName);
    if (outlet.status !== "mapped") continue;
    add(groupOf(outlet.grnName, invoice.date), "payout", invoice.balance);
  }

  // Findings.
  for (const [column, { count, firstRow, raw }] of invalidCells) {
    issues.push({ severity: "error", code: "invalid_money_cell", message: `${count.toLocaleString()} row${count === 1 ? "" : "s"} hold an unreadable "${column}" amount (first at row ${firstRow}: "${String(raw)}"). It is counted as unknown, never RM 0, so correct the source before relying on these totals.`, plain: `${count.toLocaleString()} row${count === 1 ? " has" : "s have"} an amount that could not be read. Please check the file before using these totals.` });
  }
  const unresolved = [...storeFindings.entries()].filter(([, f]) => f.status !== "excluded");
  if (unresolved.length) {
    issues.push({ severity: "warning", code: "unmapped_store", message: `${unresolved.length} FoodPanda store name${unresolved.length === 1 ? "" : "s"} did not match an outlet and ${unresolved.length === 1 ? "is" : "are"} left out of the totals: ${unresolved.map(([n, f]) => `${n} (${f.rows.toLocaleString()} rows: ${f.reason})`).join("; ")}.`, plain: `${unresolved.length === 1 ? "1 store was" : `${unresolved.length} stores were`} not recognised and left out: ${unresolved.slice(0, 4).map(([n]) => n).join(", ")}${unresolved.length > 4 ? ` and ${unresolved.length - 4} more` : ""}. Ask the admin to add ${unresolved.length === 1 ? "it" : "them"} to the outlet list.` });
  }
  if (unknownCategories.size) {
    const list = [...unknownCategories.entries()].map(([c, n]) => `${c} (${n})`).join("; ");
    issues.push({ severity: "warning", code: "foodpanda_unknown_fee_category", message: `FoodPanda fee lines in a category with no approved rule are left out of the totals: ${list}.`, plain: `${[...unknownCategories.values()].reduce((s, n) => s + n, 0)} fee lines are a type we do not count yet, so they are left out.` });
  }
  const untied = [...invoices.entries()].filter(([no, inv]) => {
    const stated = S?.rows.find((row) => text(S.at(row, "Invoice No")) === no);
    if (!stated) return false;
    const a = readMoneyCell(S!.at(stated, "Appendix A total"));
    const sum = payableByInvoice.get(no);
    return a.state === "value" && sum?.kind === "value" && Math.abs(Number(a.value) - Number(sum.value)) > 0.02 && inv.outletName !== "";
  });
  if (untied.length) {
    issues.push({ severity: "warning", code: "foodpanda_invoice_variance", message: `${untied.length.toLocaleString()} FoodPanda invoices have an Appendix A total that differs from the sum of their order payables by more than RM 0.02.`, plain: `${untied.length.toLocaleString()} invoices do not add up. Please check the file.` });
  }
  if (diagnostics.out_of_period) {
    issues.push({ severity: "warning", code: "out_of_period_row", message: `${diagnostics.out_of_period.toLocaleString()} FoodPanda order lines are dated outside ${month} and are left out.`, plain: `${diagnostics.out_of_period.toLocaleString()} rows belong to other months and were left out. Upload the file for that month to include them.` });
  }
  issues.push({ severity: "info", code: "row_classification", message: `FoodPanda statement: ${diagnostics.financial.toLocaleString()} order lines counted (${cancelledLines.toLocaleString()} customer-cancelled, kept as the approved script keeps them), ${diagnostics.excluded.toLocaleString()} excluded, ${diagnostics.unmapped.toLocaleString()} unmatched, ${diagnostics.out_of_period.toLocaleString()} out of period.` });

  const daily: PlatformDay[] = [...groups.values()]
    .sort((a, b) => a.outlet.localeCompare(b.outlet) || a.date.localeCompare(b.date))
    .map((g) => ({
      outlet: g.outlet, date: g.date, records: g.records,
      amounts: Object.fromEntries(MONEY_KEYS.map((k) => { const t = g.sums[k] ?? AMOUNT_ABSENT; return [k, t.kind === "value" ? t.value : null]; })) as Record<MoneyKey, Decimal | null>,
    }));
  return { platform: "FoodPanda", sheetName: A.sheet.name, headerRowNumber: 1, parserVersion: version, month, daily, issues, diagnostics };
}
