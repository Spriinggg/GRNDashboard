// Shared shapes for the Grab, Shopee and Apps parsers. Ported from the P&L dashboard (salesImportParser.ts).
import type { Decimal } from "./decimal";

/**
 * The money keys one parsed row can carry. platformFees is the narrow itemized platform/service fee;
 * totalDeductions is only for a settlement identity check and is never fed to a fee total.
 */
export const MONEY_KEYS = ["grossSales", "discount", "netSales", "tax", "serviceCharge", "platformFees", "advertisingSpend", "payout", "commission", "paymentGatewayFee", "adjustments", "totalDeductions"] as const;
export type MoneyKey = (typeof MONEY_KEYS)[number];

export interface FeeLine {
  feeType: "commission" | "payment_processing" | "delivery" | "service" | "marketing" | "voucher_subsidy" | "refund_adjustment" | "tax" | "other" | "unclassified";
  amount: Decimal | null;
  taxAmount: Decimal | null;
  sourceLabel: string;
}

/** Why a row did or did not contribute. Only `financial` rows carry money; a cancelled order is counted apart from completed sales. */
export type RowClass = "financial" | "cancelled" | "held" | "excluded" | "unmapped" | "out_of_period" | "blank";
export type ImportDiagnostics = Record<RowClass, number>;

/** A finding worth showing the person who uploaded the file. */
export interface ParseIssue {
  severity: "info" | "warning" | "error";
  code: string;
  /** The full, exact wording. For Finance and for developers. */
  message: string;
  /** The same finding in plain words for the person uploading. An empty string means it is not for them (a Finance decision). */
  plain?: string;
}
