import {
  addAmounts, amount, AMOUNT_ABSENT, AMOUNT_UNKNOWN, negateAmount, rateAmount, subtractAmounts,
  type Amount,
} from './decimal'
import type { MappedPlatform } from './outlet-directory'
import type { FeeLine, ParseIssue } from './platform-types'

/**
 * Pure row mapping for the Grab, Shopee and Apps exports, one adapter each,
 * implementing PARSER-CALCULATION-PLAN.md. Each adapter classifies a row first
 * and only then calculates it, so a cancelled or unrecognised row can never be
 * mistaken for a sale. Nothing here reads a workbook, resolves an outlet or
 * decides the reporting date — platform-import.ts owns those shared steps.
 *
 * Fields a rule defines are calculated exactly. Fields the plan leaves
 * undefined for a source are `unknown` (null), never a guessed formula or RM 0.
 */

/** Reads one source row by header name. */
export interface RowReader {
  /** Trimmed text, or null when the cell is blank. */
  text(column: string): string | null
  /** True when the file has this column at all. */
  has(column: string): boolean
  /**
   * An applicable money cell: a stated value, or `unknown` when it is blank or
   * malformed. A malformed cell is also recorded by the reader as an issue.
   */
  money(column: string): Amount
}

export type Classification =
  | { rowClass: 'financial'; kind: string }
  | { rowClass: 'cancelled' | 'held'; reason: string }

export interface Calculated {
  money: Record<string, Amount>
  feeLines: FeeLine[]
  /** Signed source components kept for reconciliation; never summed into a total. */
  components: Record<string, Amount>
}

export interface PlatformProfile {
  /** Columns that identify this layout. The header row is found by these. */
  headerColumns: string[]
  /** Every column a formula reads. A missing one rejects the file. */
  requiredColumns: string[]
  dateColumn: string
  outletColumn: string
  identityColumns: string[]
  /**
   * A date column Finance has not ruled out as the reporting basis. When set,
   * the parser reports how many rows the choice moves between months.
   */
  unconfirmedAlternativeDate?: string
  /**
   * The column the platform's own export is cut by. A row dated outside the
   * reporting month by `dateColumn` but inside it by this column appears in
   * this month's export only, so it counts here, dated by this column, instead
   * of being lost from both months.
   */
  exportPeriodDate?: string
}

export interface PlatformAdapter {
  profile: PlatformProfile
  classify(read: RowReader): Classification
  calculate(read: RowReader, kind: string): Calculated
  /** File-level findings from every calculated row, e.g. reconciliation variance. */
  summarize(rows: Calculated[], classified: Classification[]): ParseIssue[]
}

const fee = (feeType: FeeLine['feeType'], value: Amount, sourceLabel: string): FeeLine[] =>
  value.kind === 'absent' ? [] : [{ feeType, amount: value.kind === 'value' ? value.value : null, taxAmount: null, sourceLabel }]

const sumValues = (values: Amount[]): { total: Amount; count: number } => {
  const stated = values.filter(value => value.kind === 'value')
  return { total: stated.length ? addAmounts(...stated) : amount('0'), count: stated.length }
}

const heldCounts = (classified: Classification[]) => {
  const counts = new Map<string, number>()
  for (const item of classified) {
    if (item.rowClass !== 'held') continue
    counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1)
  }
  return [...counts.entries()].map(([reason, count]) => `${count.toLocaleString()} × ${reason}`).join('; ')
}

const heldPlain = (classified: Classification[]) => {
  const n = classified.filter(item => item.rowClass === 'held').length
  return `${n.toLocaleString()} row${n === 1 ? ' is' : 's are'} a type we do not count yet, so ${n === 1 ? 'it is' : 'they are'} left out of the totals.`
}

/* -------------------------------------------------------------------------- */
/* Grab                                                                        */
/* -------------------------------------------------------------------------- */

const GRAB_FEE_TAX = 'Tax on GrabFood/GrabMart commission, adjustments, ads'
const GRAB_EATER_COMPENSATION = 'Deduction - Eater Compensation'
const GRAB_MARKETING_SUCCESS_FEE = 'Marketing success fee'

export const grabAdapter: PlatformAdapter = {
  profile: {
    headerColumns: ['Created On', 'Store Name', 'Category'],
    requiredColumns: [
      'Created On', 'Store Name', 'Category', 'Subcategory', 'Status', 'Transaction ID', 'Amount',
      'Discount (Merchant-Funded)', 'Tax on Order Value', 'Order commission', 'Step-up commission', GRAB_FEE_TAX, 'Total',
      GRAB_MARKETING_SUCCESS_FEE,
    ],
    dateColumn: 'Created On',
    outletColumn: 'Store Name',
    identityColumns: ['Transaction ID', 'Category'],
    unconfirmedAlternativeDate: 'Transfer Date',
    // Grab's Transactions export is cut by Updated On: an order created late on
    // the last day of a month and completed after midnight is only in the next
    // month's export (owner-confirmed, 20 October 2026).
    exportPeriodDate: 'Updated On',
  },

  classify(read) {
    const category = read.text('Category')
    if (!category) {
      return read.text('Status')?.toLowerCase() === 'cancelled'
        ? { rowClass: 'cancelled', reason: 'Cancelled order with no Grab category; contributes RM 0' }
        : { rowClass: 'held', reason: 'No Category on this row' }
    }
    if (category === 'Payment') return { rowClass: 'financial', kind: 'payment' }
    if (category === 'Advertisement') return { rowClass: 'financial', kind: 'advertisement' }
    if (category === 'Adjustment') {
      const subcategory = read.text('Subcategory')
      return subcategory === GRAB_EATER_COMPENSATION
        ? { rowClass: 'financial', kind: 'eaterCompensation' }
        : { rowClass: 'held', reason: `Adjustment subcategory "${subcategory ?? '(blank)'}" has no approved rule` }
    }
    return { rowClass: 'held', reason: `Category "${category}" has no approved rule` }
  },

  calculate(read, kind): Calculated {
    if (kind === 'advertisement') {
      // Ad base + its tax, both signed in the source; the expense is positive.
      const base = read.money('Amount')
      const tax = read.money(GRAB_FEE_TAX)
      return {
        money: { advertisingSpend: negateAmount(addAmounts(base, tax)) },
        feeLines: [...fee('marketing', base, 'Amount'), ...fee('tax', tax, GRAB_FEE_TAX)],
        components: { Amount: base, [GRAB_FEE_TAX]: tax },
      }
    }
    if (kind === 'eaterCompensation') {
      // abs() per row, as the calculation script behind the approved September
      // artifact does (user decision, 21 October 2026): an appeal refund line
      // counts as a charge too, so this does not net to Finance's Grab_Summary.
      const total = read.money('Total')
      return {
        money: { adjustments: total.kind === 'value' && total.value.startsWith('-') ? negateAmount(total) : total },
        feeLines: fee('refund_adjustment', total, 'Total'),
        components: { Total: total },
      }
    }
    // Payment.
    const grossSales = read.money('Amount')
    // The export states the merchant-funded discount as a negative figure.
    // Stored as a positive reduction so netSales = Amount − discount matches
    // Finance's Grab summary (net = gross + the signed discount column).
    const signedDiscount = read.money('Discount (Merchant-Funded)')
    const discount = negateAmount(signedDiscount)
    const orderCommission = read.money('Order commission')
    const stepUpCommission = read.money('Step-up commission')
    const commissionTax = read.money(GRAB_FEE_TAX)
    // Platform / service fee is the Marketing success fee on Payment rows, as in
    // the approved calculation script. Grab exports it negative; the expense is positive.
    const marketingSuccessFee = read.money(GRAB_MARKETING_SUCCESS_FEE)
    return {
      money: {
        grossSales,
        discount,
        netSales: subtractAmounts(grossSales, discount),
        tax: read.money('Tax on Order Value'),
        commission: negateAmount(addAmounts(orderCommission, stepUpCommission, commissionTax)),
        platformFees: negateAmount(marketingSuccessFee),
        // The plan defines no Grab rule for these; unknown, never guessed.
        serviceCharge: AMOUNT_UNKNOWN,
        payout: AMOUNT_UNKNOWN,
        paymentGatewayFee: AMOUNT_UNKNOWN,
        totalDeductions: AMOUNT_UNKNOWN,
      },
      feeLines: [
        ...fee('commission', orderCommission, 'Order commission'),
        ...fee('commission', stepUpCommission, 'Step-up commission'),
        ...fee('tax', commissionTax, GRAB_FEE_TAX),
        ...fee('service', marketingSuccessFee, GRAB_MARKETING_SUCCESS_FEE),
      ],
      components: {
        'Discount (Merchant-Funded)': signedDiscount,
        'Order commission': orderCommission,
        'Step-up commission': stepUpCommission,
        [GRAB_FEE_TAX]: commissionTax,
        [GRAB_MARKETING_SUCCESS_FEE]: marketingSuccessFee,
      },
    }
  },

  summarize(_rows, classified) {
    const held = heldCounts(classified)
    return held ? [{ severity: 'warning', code: 'held_rows', message: `Grab rows held out of totals: ${held}.`, plain: heldPlain(classified) }] : []
  },
}

/* -------------------------------------------------------------------------- */
/* Shopee                                                                      */
/* -------------------------------------------------------------------------- */

const SHOPEE_DISCOUNT_COLUMNS = [
  'Item discounts', 'Flash sale discount', 'Platform Flash Sale Subsidy', 'Food Voucher Subsidy',
  'Merchant Group Order Frame Discount Subsidy',
]

export const shopeeAdapter: PlatformAdapter = {
  profile: {
    headerColumns: ['Complete Time', 'Store Name', 'Order Status'],
    requiredColumns: [
      'Complete Time', 'Store Name', 'Order Status', 'Order ID', 'Food original price', ...SHOPEE_DISCOUNT_COLUMNS,
      'Surcharge fee', 'Merchant Prepaid Subsidy', 'Earnings',
    ],
    dateColumn: 'Complete Time',
    outletColumn: 'Store Name',
    identityColumns: ['Order ID'],
  },

  classify(read) {
    const status = read.text('Order Status')
    const normalized = status?.toLowerCase()
    if (normalized === 'completed') return { rowClass: 'financial', kind: 'completed' }
    if (normalized === 'cancelled') return { rowClass: 'cancelled', reason: 'Cancelled order; contributes RM 0' }
    return { rowClass: 'held', reason: `Order status "${status ?? '(blank)'}" has no approved rule` }
  },

  calculate(read) {
    const grossSales = read.money('Food original price')
    const discount = addAmounts(...SHOPEE_DISCOUNT_COLUMNS.map(column => read.money(column)))
    const surcharge = read.money('Surcharge fee')
    const prepaidSubsidy = read.money('Merchant Prepaid Subsidy')
    // Earnings is the SST basis only. It is not mapped to payout.
    const earnings = read.money('Earnings')
    return {
      money: {
        grossSales,
        discount,
        netSales: subtractAmounts(grossSales, discount),
        tax: rateAmount(earnings, 6n, 100n),
        commission: addAmounts(surcharge, prepaidSubsidy),
        serviceCharge: AMOUNT_UNKNOWN,
        platformFees: AMOUNT_UNKNOWN,
        payout: AMOUNT_UNKNOWN,
        paymentGatewayFee: AMOUNT_UNKNOWN,
        adjustments: AMOUNT_UNKNOWN,
        totalDeductions: AMOUNT_UNKNOWN,
      },
      feeLines: [
        ...fee('commission', surcharge, 'Surcharge fee'),
        ...fee('commission', prepaidSubsidy, 'Merchant Prepaid Subsidy'),
      ],
      components: { Earnings: earnings },
    }
  },

  summarize(_rows, classified) {
    const held = heldCounts(classified)
    return held ? [{ severity: 'warning', code: 'held_rows', message: `Shopee rows held out of totals: ${held}.`, plain: heldPlain(classified) }] : []
  },
}

/* -------------------------------------------------------------------------- */
/* Apps                                                                        */
/* -------------------------------------------------------------------------- */

/** A promo or voucher is present when the cell is neither blank nor "-". */
const codePresent = (value: string | null) => value !== null && value !== '-'

export const appsAdapter: PlatformAdapter = {
  profile: {
    headerColumns: ['Order Date', 'Outlet Name', 'Grand Total (RM)'],
    requiredColumns: [
      'Order Date', 'Outlet Name', 'Order ID', 'Order Type', 'Status', 'Subtotal (RM)', 'Tax (RM)',
      'Grand Total (RM)', 'Promo Code', 'Voucher Code',
    ],
    dateColumn: 'Order Date',
    outletColumn: 'Outlet Name',
    identityColumns: ['Order ID'],
  },

  classify(read) {
    // Every status except Cancelled counts, whatever the payment status, as in
    // the approved calculation script.
    return read.text('Status')?.toLowerCase() === 'cancelled'
      ? { rowClass: 'cancelled', reason: 'Cancelled order; contributes RM 0' }
      : { rowClass: 'financial', kind: 'order' }
  },

  calculate(read) {
    const subtotal = read.money('Subtotal (RM)')
    const statedTax = read.money('Tax (RM)')
    const grandTotal = read.money('Grand Total (RM)')
    const promo = codePresent(read.text('Promo Code')) || codePresent(read.text('Voucher Code'))
    const discount = promo ? subtractAmounts(addAmounts(subtotal, statedTax), grandTotal) : amount('0')
    const netSales = subtractAmounts(subtotal, discount)
    const dineIn = read.text('Order Type')?.toLowerCase() === 'dinein'
    // What the discount equation leaves unexplained against Grand Total. Zero by
    // construction on a promo row; on any other row it is real variance.
    const residual = subtractAmounts(addAmounts(subtotal, statedTax), discount, grandTotal)
    return {
      money: {
        grossSales: subtotal,
        discount,
        netSales,
        tax: dineIn ? rateAmount(netSales, 6n, 100n) : statedTax,
        serviceCharge: dineIn ? rateAmount(netSales, 10n, 100n) : amount('0'),
        // The app is an own channel with no settlement or fee source.
        commission: AMOUNT_UNKNOWN,
        platformFees: AMOUNT_UNKNOWN,
        payout: AMOUNT_UNKNOWN,
        paymentGatewayFee: AMOUNT_UNKNOWN,
        adjustments: AMOUNT_UNKNOWN,
        totalDeductions: AMOUNT_UNKNOWN,
      },
      feeLines: [],
      components: {
        'Tax (RM)': statedTax,
        residual,
        promo: promo ? amount('1') : amount('0'),
        'Delivery Fee (RM)': read.has('Delivery Fee (RM)') ? read.money('Delivery Fee (RM)') : AMOUNT_ABSENT,
      },
    }
  },

  summarize(rows) {
    const issues: ParseIssue[] = []
    const isPromo = (row: Calculated) => row.components.promo?.kind === 'value' && row.components.promo.value === '1'
    const nonZero = (value: Amount | undefined) => value?.kind === 'value' && Number(value.value) !== 0

    const unreconciled = rows.filter(row => !isPromo(row) && nonZero(row.components.residual))
    if (unreconciled.length) {
      const { total } = sumValues(unreconciled.map(row => row.components.residual))
      issues.push({
        severity: 'warning',
        code: 'apps_total_variance',
        message: `${unreconciled.length.toLocaleString()} Apps orders without a promo or voucher do not reconcile: `
          + `Subtotal + Tax − Grand Total totals RM ${total.kind === 'value' ? total.value : 'unknown'}. Their discount stays 0 `
          + 'as the rule states; the variance is reported, not absorbed.',
      })
    }
    const promoWithDelivery = rows.filter(row => isPromo(row) && nonZero(row.components['Delivery Fee (RM)']))
    if (promoWithDelivery.length) {
      const { total } = sumValues(promoWithDelivery.map(row => row.components['Delivery Fee (RM)']))
      issues.push({
        severity: 'warning',
        code: 'apps_discount_includes_delivery_fee',
        message: `${promoWithDelivery.length.toLocaleString()} promo or voucher orders carry a delivery fee (RM `
          + `${total.kind === 'value' ? total.value : 'unknown'} in total). Grand Total includes it, so the discount `
          + 'equation (Subtotal + Tax − Grand Total) understates those discounts. Finance must confirm the equation.',
      })
    }
    const negative = rows.filter(row => row.money.discount?.kind === 'value' && row.money.discount.value.startsWith('-'))
    if (negative.length) {
      issues.push({
        severity: 'warning',
        code: 'apps_negative_discount',
        message: `${negative.length.toLocaleString()} Apps promo orders produce a negative discount from the equation. `
          + 'They are kept as calculated, not clipped.',
      })
    }
    return issues
  },
}

export const PLATFORM_ADAPTERS: Record<MappedPlatform, PlatformAdapter> = {
  Grab: grabAdapter,
  Shopee: shopeeAdapter,
  Apps: appsAdapter,
}
