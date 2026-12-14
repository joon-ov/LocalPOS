import { localDayKey } from './constants'
import { formatCentavos } from './money'

/**
 * Sales domain rules shared by main and the renderer (feature 03).
 * Remaining stock caps, quantity parsing, payment references and receipt
 * numbering live here so both sides apply exactly the same rules.
 */

/** Maximum units of one product in a single sale line (untracked cap). */
export const MAX_LINE_QUANTITY = 999
/** Guard against pathological carts; the UI never builds one this large. */
export const MAX_CART_LINES = 200
export const MAX_PAYMENT_REFERENCE_LENGTH = 40

/** Printable ASCII including the space; control characters are rejected. */
const PRINTABLE_ASCII = /^[\u0020-\u007e]*$/

export function receiptDayKey(date: Date = new Date()): string {
  return localDayKey(date)
}

/** Receipt numbers are `INV-YYYYMMDD-NNNN` with a per-local-day sequence. */
export function formatReceiptNo(dayKey: string, sequence: number): string {
  return `INV-${dayKey}-${String(Math.max(1, Math.trunc(sequence))).padStart(4, '0')}`
}

/** Available units for one line: tracked stock (capped) or the 999 untracked cap. */
export function lineQuantityCap(tracked: boolean, stockAvailable: number): number {
  if (!tracked) return MAX_LINE_QUANTITY
  return Math.max(0, Math.min(Math.trunc(stockAvailable), MAX_LINE_QUANTITY))
}

export function parseQuantityInput(text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isSafeInteger(value) ? value : null
}

/** Field message for a typed quantity, or null when it is valid. */
export function quantityError(text: string, cap: number): string | null {
  const value = parseQuantityInput(text)
  if (value === null) {
    return text.trim() === '' ? 'Enter a quantity.' : 'Enter a whole number.'
  }
  if (value < 1) return 'Enter at least 1.'
  if (value > cap) {
    return cap <= 0
      ? 'This product is out of stock.'
      : `Only ${cap} of this product can be sold in one line.`
  }
  return null
}

/** Toast copy when a line cannot grow any further. */
export function lineLimitMessage(
  name: string,
  tracked: boolean,
  stockAvailable: number,
): string {
  const cap = lineQuantityCap(tracked, stockAvailable)
  if (cap <= 0) return `${name} is out of stock.`
  if (!tracked || stockAvailable >= MAX_LINE_QUANTITY) {
    return `Up to ${MAX_LINE_QUANTITY} of ${name} can be sold in one line.`
  }
  return `Only ${cap} of ${name} in stock.`
}

/** Trims a payment reference and treats empty as absent. */
export function normalizePaymentReference(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** Reference rule: printable ASCII, 40 characters or fewer after trimming. */
export function paymentReferenceError(value: string): string | null {
  const reference = value.trim()
  if (reference.length > MAX_PAYMENT_REFERENCE_LENGTH) {
    return `Reference must be ${MAX_PAYMENT_REFERENCE_LENGTH} characters or fewer.`
  }
  if (!PRINTABLE_ASCII.test(reference)) {
    return 'Use letters, numbers and standard symbols only.'
  }
  return null
}

/** Exact shortfall copy used by the renderer and main (feature 06 §9). */
export function cashShortfallMessage(
  totalCentavos: number,
  tenderedCentavos: number,
): string {
  return `Amount is ${formatCentavos(totalCentavos - tenderedCentavos)} short of the total.`
}

export const CASH_MISSING_MESSAGE = 'Enter the amount the customer gave.'
export const CASH_TOO_LARGE_MESSAGE = 'That amount looks too large. Check the entry.'
