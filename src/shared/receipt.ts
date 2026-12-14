import { PAYMENT_METHOD_LABELS } from './constants'
import type { DiscountType, PaymentMethod, Role, SaleStatus } from './constants'
import { formatBasisPoints, discountLabel } from './pricing'
import type { CartTotals, DiscountConfig, TaxConfig } from './pricing'
import { receiptDayKey } from './sales'
import type { SalesStoreProfile } from './types'

/**
 * Digital receipt projection (feature 07 §7).
 * The same DTO feeds the draft preview, the final receipt and the exported
 * document, so those three can never diverge (FR-RCPT-17). It contains only
 * immutable sale snapshots plus the current store header/footer.
 */

export type ReceiptStatus = 'DRAFT' | 'PAID' | 'VOIDED'
export type ReceiptFormat = 'pdf' | 'png'
export const RECEIPT_FORMATS = ['pdf', 'png'] as const

export interface ReceiptStore {
  name: string
  address: string
  contact: string
  tin: string
  logoDataUrl: string | null
}

export interface ReceiptItem {
  name: string
  sku: string
  quantity: number
  unitPriceCentavos: number
  lineTotalCentavos: number
}

export interface ReceiptPayment {
  method: PaymentMethod
  methodLabel: string
  amountTenderedCentavos: number | null
  changeCentavos: number | null
  reference: string | null
}

export interface ReceiptTotals {
  subtotalCentavos: number
  discountCentavos: number
  discountLabel: string
  taxCentavos: number
  taxRateBp: number
  taxInclusive: boolean
  totalCentavos: number
}

export interface ReceiptVoid {
  reason: string
  byName: string
  at: string
}

export interface ReceiptDTO {
  store: ReceiptStore
  /** Stored receipt number, or "Pending" for a draft. */
  receiptNo: string
  status: ReceiptStatus
  createdAt: string
  cashierName: string
  payment: ReceiptPayment
  items: ReceiptItem[]
  totals: ReceiptTotals
  void: ReceiptVoid | null
  footer: string
}

export interface ReceiptExportInput {
  saleId: string
  format: ReceiptFormat
}

export type ReceiptExportResult = { cancelled: true } | { cancelled: false; path: string }

export interface ReceiptShowInFolderInput {
  path: string
}

/** `COMPLETED` sales are shown as `PAID`; a void keeps every original amount. */
export function receiptStatusFromSale(status: SaleStatus): ReceiptStatus {
  return status === 'VOIDED' ? 'VOIDED' : 'PAID'
}

export function receiptFileName(receiptNo: string, format: ReceiptFormat): string {
  return `${receiptNo}.${format}`
}

/** Label for the stored tax snapshot, e.g. "VAT included (12%)". */
export function receiptTaxLabel(totals: Pick<ReceiptTotals, 'taxRateBp' | 'taxInclusive'>): string {
  if (totals.taxRateBp <= 0) return 'Tax'
  const percent = formatBasisPoints(totals.taxRateBp)
  return totals.taxInclusive ? `VAT included (${percent}%)` : `VAT (${percent}%)`
}

/**
 * Receipt visibility (feature 07 §3): Cashiers may view their own sales from
 * the current local day only; Manager and Admin may view any sale.
 */
export function canViewReceipt(
  role: Role,
  actorId: string,
  sale: { cashierId: string; createdAt: string },
  now: Date = new Date(),
): boolean {
  if (role !== 'CASHIER') return true
  if (sale.cashierId !== actorId) return false
  const created = new Date(sale.createdAt)
  if (Number.isNaN(created.getTime())) return false
  return receiptDayKey(created) === receiptDayKey(now)
}

export interface DraftReceiptInput {
  store: SalesStoreProfile
  receiptNo?: string
  status?: ReceiptStatus
  createdAt: string
  cashierName: string
  paymentMethod: PaymentMethod
  amountTenderedCentavos: number | null
  changeCentavos: number | null
  reference: string | null
  items: readonly {
    name: string
    sku: string
    quantity: number
    unitPriceCentavos: number
  }[]
  discount: DiscountConfig
  tax: TaxConfig
  totals: CartTotals
}

function storeFromProfile(profile: SalesStoreProfile): ReceiptStore {
  return {
    name: profile.name,
    address: profile.address,
    contact: profile.contact,
    tin: profile.tin,
    // Logo management arrives with Settings (M8); the renderer shows initials.
    logoDataUrl: null,
  }
}

function discountLabelFor(type: DiscountType, value: number, appliedCentavos: number): string {
  if (appliedCentavos <= 0) return 'Discount'
  return discountLabel({ type, value })
}

/**
 * Builds the live draft DTO from in-memory cart data. The receipt number stays
 * "Pending" and the status stays DRAFT until main has persisted the sale.
 */
export function buildDraftReceipt(input: DraftReceiptInput): ReceiptDTO {
  const status = input.status ?? 'DRAFT'
  const items = input.items.map((item) => ({
    name: item.name,
    sku: item.sku,
    quantity: item.quantity,
    unitPriceCentavos: item.unitPriceCentavos,
    lineTotalCentavos: item.unitPriceCentavos * item.quantity,
  }))

  return {
    store: storeFromProfile(input.store),
    receiptNo: input.receiptNo ?? 'Pending',
    status,
    createdAt: input.createdAt,
    cashierName: input.cashierName,
    payment: {
      method: input.paymentMethod,
      methodLabel: PAYMENT_METHOD_LABELS[input.paymentMethod],
      amountTenderedCentavos: input.paymentMethod === 'CASH' ? input.amountTenderedCentavos : null,
      changeCentavos: input.paymentMethod === 'CASH' ? input.changeCentavos : null,
      reference: input.paymentMethod === 'CASH' ? null : input.reference,
    },
    items,
    totals: {
      subtotalCentavos: input.totals.subtotalCentavos,
      discountCentavos: input.totals.discountCentavos,
      discountLabel: discountLabelFor(
        input.discount.type,
        input.discount.value,
        input.totals.discountCentavos,
      ),
      taxCentavos: input.totals.taxCentavos,
      taxRateBp: input.tax.enabled ? Math.max(0, Math.trunc(input.tax.rateBp)) : 0,
      taxInclusive: input.tax.enabled && input.tax.inclusive,
      totalCentavos: input.totals.totalCentavos,
    },
    void: null,
    footer: input.store.receiptFooter,
  }
}
