import { describe, expect, it } from 'vitest'
import {
  NO_DISCOUNT,
  cashChangeCentavos,
  computeCartTotals,
  discountCentavos,
  discountLabel,
  exceedsDiscountCap,
  formatBasisPoints,
  lineTotalCentavos,
  quickCashAmounts,
  subtotalCentavos,
  taxLabel,
} from '../../src/shared/pricing'
import type { DiscountConfig, TaxConfig } from '../../src/shared/pricing'

const EXCLUSIVE_12: TaxConfig = { enabled: true, rateBp: 1200, inclusive: false }
const INCLUSIVE_12: TaxConfig = { enabled: true, rateBp: 1200, inclusive: true }
const NO_TAX: TaxConfig = { enabled: false, rateBp: 1200, inclusive: false }

/** 2 × ₱100.00 + 3 × ₱25.00 = ₱275.00 */
const LINES = [
  { unitPriceCentavos: 10_000, quantity: 2 },
  { unitPriceCentavos: 2_500, quantity: 3 },
]

function percent(value: number): DiscountConfig {
  return { type: 'PERCENT', value }
}

function fixed(value: number): DiscountConfig {
  return { type: 'FIXED', value }
}

describe('line and subtotal amounts', () => {
  it('multiplies price by quantity in integer centavos', () => {
    expect(lineTotalCentavos(12_000, 3)).toBe(36_000)
    expect(lineTotalCentavos(0, 5)).toBe(0)
  })

  it('sums every line', () => {
    expect(subtotalCentavos(LINES)).toBe(27_500)
    expect(subtotalCentavos([])).toBe(0)
  })
})

describe('discounts', () => {
  it('rounds a percent discount half-up exactly once', () => {
    expect(discountCentavos(27_500, percent(1_000))).toBe(2_750)
    expect(discountCentavos(27_333, percent(1_250))).toBe(3_417) // 3416.625
    expect(discountCentavos(100, percent(1_250))).toBe(13) // 12.5 → 13
  })

  it('caps a percent discount at 100% and ignores invalid values', () => {
    expect(discountCentavos(27_500, percent(20_000))).toBe(27_500)
    expect(discountCentavos(27_500, percent(-500))).toBe(0)
  })

  it('caps a fixed discount at the subtotal', () => {
    expect(discountCentavos(27_500, fixed(5_000))).toBe(5_000)
    expect(discountCentavos(27_500, fixed(99_999))).toBe(27_500)
    expect(discountCentavos(27_500, fixed(-1))).toBe(0)
  })

  it('treats NONE as no discount whatever its value', () => {
    expect(discountCentavos(27_500, { type: 'NONE', value: 5_000 })).toBe(0)
    expect(discountCentavos(27_500, NO_DISCOUNT)).toBe(0)
  })
})

describe('computeCartTotals', () => {
  it('adds exclusive tax to the total', () => {
    expect(computeCartTotals(LINES, NO_DISCOUNT, EXCLUSIVE_12)).toEqual({
      subtotalCentavos: 27_500,
      discountCentavos: 0,
      taxableBaseCentavos: 27_500,
      taxCentavos: 3_300,
      totalCentavos: 30_800,
    })
  })

  it('applies the discount before tax', () => {
    expect(computeCartTotals(LINES, percent(1_000), EXCLUSIVE_12)).toEqual({
      subtotalCentavos: 27_500,
      discountCentavos: 2_750,
      taxableBaseCentavos: 24_750,
      taxCentavos: 2_970,
      totalCentavos: 27_720,
    })
  })

  it('treats inclusive prices as tax-inclusive (total is the base)', () => {
    expect(computeCartTotals(LINES, NO_DISCOUNT, INCLUSIVE_12)).toEqual({
      subtotalCentavos: 27_500,
      discountCentavos: 0,
      taxableBaseCentavos: 27_500,
      taxCentavos: 2_946, // 27500 − 27500 / 1.12
      totalCentavos: 27_500,
    })

    expect(computeCartTotals(LINES, percent(1_000), INCLUSIVE_12)).toEqual({
      subtotalCentavos: 27_500,
      discountCentavos: 2_750,
      taxableBaseCentavos: 24_750,
      taxCentavos: 2_652,
      totalCentavos: 24_750,
    })
  })

  it('charges no tax when tax is disabled, even if inclusive is set', () => {
    expect(computeCartTotals(LINES, NO_DISCOUNT, NO_TAX)).toEqual({
      subtotalCentavos: 27_500,
      discountCentavos: 0,
      taxableBaseCentavos: 27_500,
      taxCentavos: 0,
      totalCentavos: 27_500,
    })

    expect(
      computeCartTotals(LINES, NO_DISCOUNT, { enabled: false, rateBp: 1200, inclusive: true }),
    ).toEqual({
      subtotalCentavos: 27_500,
      discountCentavos: 0,
      taxableBaseCentavos: 27_500,
      taxCentavos: 0,
      totalCentavos: 27_500,
    })
  })

  it('applies a fixed discount before tax', () => {
    expect(computeCartTotals(LINES, fixed(5_000), EXCLUSIVE_12)).toEqual({
      subtotalCentavos: 27_500,
      discountCentavos: 5_000,
      taxableBaseCentavos: 22_500,
      taxCentavos: 2_700,
      totalCentavos: 25_200,
    })
  })

  it('rounds centavos half-up for both tax modes', () => {
    expect(
      computeCartTotals([{ unitPriceCentavos: 101, quantity: 1 }], NO_DISCOUNT, EXCLUSIVE_12),
    ).toMatchObject({ taxCentavos: 12, totalCentavos: 113 })

    expect(
      computeCartTotals([{ unitPriceCentavos: 1_000, quantity: 1 }], NO_DISCOUNT, INCLUSIVE_12),
    ).toMatchObject({ taxCentavos: 107, totalCentavos: 1_000 })
  })
})

describe('cashier discount cap', () => {
  it('allows a discount up to and including the cap', () => {
    expect(exceedsDiscountCap(1_000, 10_000, 10)).toBe(false)
    expect(exceedsDiscountCap(1_001, 10_000, 10)).toBe(true)
  })

  it('uses integer cross-multiplication and clamps the cap', () => {
    expect(exceedsDiscountCap(9_999, 100_000, 10)).toBe(false) // 9.999%
    expect(exceedsDiscountCap(10_001, 100_000, 10)).toBe(true)
    expect(exceedsDiscountCap(100, 100, 150)).toBe(false) // cap clamps to 100%
    expect(exceedsDiscountCap(1, 100, -10)).toBe(true) // negative cap clamps to 0%
  })

  it('treats a null cap as unlimited and a zero subtotal defensively', () => {
    expect(exceedsDiscountCap(999_999, 1_000, null)).toBe(false)
    expect(exceedsDiscountCap(0, 0, 10)).toBe(false)
    expect(exceedsDiscountCap(1, 0, 10)).toBe(true)
  })
})

describe('display labels', () => {
  it('formats basis points with up to two decimals', () => {
    expect(formatBasisPoints(0)).toBe('0')
    expect(formatBasisPoints(99)).toBe('0.99')
    expect(formatBasisPoints(1_200)).toBe('12')
    expect(formatBasisPoints(1_205)).toBe('12.05')
    expect(formatBasisPoints(1_250)).toBe('12.5')
    expect(formatBasisPoints(10_000)).toBe('100')
  })

  it('labels percent and fixed discounts', () => {
    expect(discountLabel(percent(1_250))).toBe('Discount (12.5%)')
    expect(discountLabel(fixed(5_000))).toBe('Discount')
    expect(discountLabel(NO_DISCOUNT)).toBe('Discount')
  })

  it('labels tax modes', () => {
    expect(taxLabel(NO_TAX)).toBe('Tax')
    expect(taxLabel(EXCLUSIVE_12)).toBe('VAT (12%)')
    expect(taxLabel(INCLUSIVE_12)).toBe('VAT included (12%)')
  })
})

describe('cash handling', () => {
  it('offers the exact total and round-up quick amounts', () => {
    expect(quickCashAmounts(27_550)).toEqual([
      { label: 'Exact', amountCentavos: 27_550 },
      { label: '+₱100', amountCentavos: 30_000 },
      { label: '+₱500', amountCentavos: 50_000 },
      { label: '+₱1,000', amountCentavos: 100_000 },
    ])
  })

  it('never offers less than the total for an exact multiple', () => {
    expect(quickCashAmounts(30_000)).toEqual([
      { label: 'Exact', amountCentavos: 30_000 },
      { label: '+₱100', amountCentavos: 30_000 },
      { label: '+₱500', amountCentavos: 50_000 },
      { label: '+₱1,000', amountCentavos: 100_000 },
    ])
  })

  it('treats a negative or zero total as zero', () => {
    expect(quickCashAmounts(-500)).toEqual([
      { label: 'Exact', amountCentavos: 0 },
      { label: '+₱100', amountCentavos: 0 },
      { label: '+₱500', amountCentavos: 0 },
      { label: '+₱1,000', amountCentavos: 0 },
    ])
  })

  it('computes change only when cash covers the total', () => {
    expect(cashChangeCentavos(27_550, 40_000)).toBe(12_450)
    expect(cashChangeCentavos(27_550, 27_550)).toBe(0)
    expect(cashChangeCentavos(27_550, 27_549)).toBeNull()
    expect(cashChangeCentavos(27_550, Number.NaN)).toBeNull()
  })
})
