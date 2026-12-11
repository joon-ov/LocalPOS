import type { DiscountType } from './constants'
import { roundHalfUp } from './money'

/**
 * Canonical money and pricing module (architecture §6).
 * Pure, shared by the renderer for live previews and by main before a sale is
 * persisted. `roundHalfUp` is the only rounding point; every value is an
 * integer number of centavos.
 */

export interface PricedLine {
  unitPriceCentavos: number
  quantity: number
}

export interface DiscountConfig {
  type: DiscountType
  /** PERCENT: basis points (1200 = 12%); FIXED: centavos; NONE: 0. */
  value: number
}

export interface TaxConfig {
  enabled: boolean
  /** Basis points (1200 = 12%). */
  rateBp: number
  /** Prices already include tax, so the total is the taxable base. */
  inclusive: boolean
}

export interface CartTotals {
  subtotalCentavos: number
  discountCentavos: number
  taxableBaseCentavos: number
  taxCentavos: number
  totalCentavos: number
}

export const NO_DISCOUNT: DiscountConfig = { type: 'NONE', value: 0 }

export function lineTotalCentavos(unitPriceCentavos: number, quantity: number): number {
  return unitPriceCentavos * quantity
}

export function subtotalCentavos(lines: readonly PricedLine[]): number {
  return lines.reduce((total, line) => total + lineTotalCentavos(line.unitPriceCentavos, line.quantity), 0)
}

/**
 * Applies a discount to the subtotal.
 * A fixed discount is capped at the subtotal; a percent discount is capped at
 * 100% (10,000 basis points). Invalid values are clamped, never trusted.
 */
export function discountCentavos(subtotalValue: number, discount: DiscountConfig): number {
  const base = Math.max(0, Math.trunc(subtotalValue))
  if (discount.type === 'PERCENT') {
    const bp = Math.min(Math.max(0, Math.trunc(discount.value)), 10_000)
    return roundHalfUp((base * bp) / 10_000)
  }
  if (discount.type === 'FIXED') {
    return Math.min(Math.max(0, Math.trunc(discount.value)), base)
  }
  return 0
}

export function computeCartTotals(
  lines: readonly PricedLine[],
  discount: DiscountConfig,
  tax: TaxConfig,
): CartTotals {
  const subtotal = subtotalCentavos(lines)
  const appliedDiscount = discountCentavos(subtotal, discount)
  const taxableBase = subtotal - appliedDiscount

  let appliedTax = 0
  if (tax.enabled) {
    const rateBp = Math.min(Math.max(0, Math.trunc(tax.rateBp)), 10_000)
    if (tax.inclusive) {
      // base − base / (1 + rate), evaluated with integers only.
      appliedTax = roundHalfUp(taxableBase - (taxableBase * 10_000) / (10_000 + rateBp))
    } else {
      appliedTax = roundHalfUp((taxableBase * rateBp) / 10_000)
    }
  }

  const total = tax.inclusive ? taxableBase : taxableBase + appliedTax

  return {
    subtotalCentavos: subtotal,
    discountCentavos: appliedDiscount,
    taxableBaseCentavos: taxableBase,
    taxCentavos: appliedTax,
    totalCentavos: total,
  }
}

/**
 * True when the applied discount, as a share of the subtotal, is above the
 * cashier cap. Uses integer cross-multiplication so no float is involved.
 * A null cap means unlimited (Manager/Admin).
 */
export function exceedsDiscountCap(
  discountValueCentavos: number,
  subtotalValueCentavos: number,
  capPercent: number | null,
): boolean {
  if (capPercent === null) return false
  if (subtotalValueCentavos <= 0) return discountValueCentavos > 0
  const cap = Math.min(Math.max(0, capPercent), 100)
  return discountValueCentavos * 100 > cap * subtotalValueCentavos
}

/** Formats basis points as a percentage with up to two decimals: 1200 → "12". */
export function formatBasisPoints(basisPoints: number): string {
  const bp = Math.max(0, Math.trunc(basisPoints))
  const whole = Math.floor(bp / 100)
  const fraction = bp % 100
  if (fraction === 0) return String(whole)
  return `${whole}.${String(fraction).padStart(2, '0').replace(/0$/, '')}`
}

export function discountLabel(discount: DiscountConfig): string {
  if (discount.type === 'PERCENT') {
    return `Discount (${formatBasisPoints(discount.value)}%)`
  }
  return 'Discount'
}

export function taxLabel(tax: TaxConfig): string {
  if (!tax.enabled) return 'Tax'
  const percent = formatBasisPoints(tax.rateBp)
  return tax.inclusive ? `VAT included (${percent}%)` : `VAT (${percent}%)`
}

export interface QuickCashAmount {
  label: string
  amountCentavos: number
}

function roundUpTo(value: number, step: number): number {
  return Math.ceil(value / step) * step
}

/**
 * Cash quick-tender chips: the exact total, then the total rounded up to the
 * next ₱100, ₱500 and ₱1,000. Values are never below the total.
 */
export function quickCashAmounts(totalCentavos: number): QuickCashAmount[] {
  const total = Math.max(0, Math.trunc(totalCentavos))
  return [
    { label: 'Exact', amountCentavos: total },
    { label: '+₱100', amountCentavos: roundUpTo(total, 10_000) },
    { label: '+₱500', amountCentavos: roundUpTo(total, 50_000) },
    { label: '+₱1,000', amountCentavos: roundUpTo(total, 100_000) },
  ]
}

/** Change due, or null when the tendered amount is below the total. */
export function cashChangeCentavos(
  totalCentavos: number,
  tenderedCentavos: number,
): number | null {
  if (!Number.isFinite(tenderedCentavos) || tenderedCentavos < totalCentavos) return null
  return tenderedCentavos - totalCentavos
}
