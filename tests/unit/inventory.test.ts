import { describe, expect, it } from 'vitest'
import { MAX_STOCK_QUANTITY } from '../../src/shared/products'
import {
  MOVEMENT_REASON_MAX_LENGTH,
  adjustmentDelta,
  adjustmentQuantityError,
  dayKeyEndExclusiveIso,
  dayKeyStartIso,
  isValidDayKey,
  outOfStockMessage,
  previewAdjustment,
  reasonError,
  signedDelta,
  stockValueCentavos,
} from '../../src/shared/inventory'
import {
  inventoryAdjustInputSchema,
  inventoryListInputSchema,
  inventoryMovementsInputSchema,
} from '../../src/shared/schemas'

describe('adjustment quantity rules', () => {
  it('accepts positive IN/OUT quantities within range', () => {
    expect(adjustmentQuantityError('ADJUSTMENT_IN', 6, 1)).toBeNull()
    expect(adjustmentQuantityError('ADJUSTMENT_IN', 6, 24)).toBeNull()
    expect(adjustmentQuantityError('ADJUSTMENT_OUT', 6, 6)).toBeNull()
    expect(adjustmentQuantityError('ADJUSTMENT_IN', 0, MAX_STOCK_QUANTITY)).toBeNull()
    expect(adjustmentQuantityError('CORRECTION', 6, 0)).toBeNull()
  })

  it('rejects zero for IN/OUT and anything above the cap', () => {
    expect(adjustmentQuantityError('ADJUSTMENT_IN', 6, 0)).toMatch(/at least 1/)
    expect(adjustmentQuantityError('ADJUSTMENT_OUT', 6, 0)).toMatch(/at least 1/)
    expect(adjustmentQuantityError('ADJUSTMENT_IN', 6, MAX_STOCK_QUANTITY + 1)).toMatch(/too high/)
    expect(adjustmentQuantityError('CORRECTION', 6, -1)).toMatch(/negative/)
  })

  it('refuses an OUT larger than the stock on hand with the available amount', () => {
    const message = adjustmentQuantityError('ADJUSTMENT_OUT', 6, 7)
    expect(message).toBe(outOfStockMessage(6))
    expect(message).toBe('Only 6 on hand. Enter 6 or fewer.')
  })

  it('rejects non-integers', () => {
    expect(adjustmentQuantityError('ADJUSTMENT_IN', 6, 2.5)).toMatch(/whole number/)
  })
})

describe('adjustment delta and preview', () => {
  it('computes signed deltas for each adjustment type', () => {
    expect(adjustmentDelta('ADJUSTMENT_IN', 6, 24)).toBe(24)
    expect(adjustmentDelta('ADJUSTMENT_OUT', 6, 4)).toBe(-4)
    expect(adjustmentDelta('CORRECTION', 22, 18)).toBe(-4)
    expect(adjustmentDelta('CORRECTION', 10, 10)).toBe(0)
  })

  it('previews current → new with the delta', () => {
    expect(previewAdjustment('ADJUSTMENT_IN', 6, 24)).toEqual({
      delta: 24,
      newStock: 30,
      error: null,
    })
    expect(previewAdjustment('ADJUSTMENT_OUT', 22, 4)).toEqual({
      delta: -4,
      newStock: 18,
      error: null,
    })
  })

  it('keeps the current quantity and reports the error when the input is invalid', () => {
    const preview = previewAdjustment('ADJUSTMENT_OUT', 6, 7)
    expect(preview).toEqual({ delta: 0, newStock: 6, error: outOfStockMessage(6) })
  })

  it('allows a zero-delta correction', () => {
    expect(previewAdjustment('CORRECTION', 10, 10)).toEqual({
      delta: 0,
      newStock: 10,
      error: null,
    })
  })
})

describe('reason rules', () => {
  it('requires 3–200 characters after trimming', () => {
    expect(reasonError('ab')).toMatch(/at least 3/)
    expect(reasonError('abc')).toBeNull()
    expect(reasonError('  abc  ')).toBeNull()
    expect(reasonError('a'.repeat(MOVEMENT_REASON_MAX_LENGTH))).toBeNull()
    expect(reasonError('a'.repeat(MOVEMENT_REASON_MAX_LENGTH + 1))).toMatch(/200/)
    expect(reasonError('   ')).toMatch(/at least 3/)
  })
})

describe('stock value and signed deltas', () => {
  it('multiplies quantity by cost in integer centavos', () => {
    expect(stockValueCentavos(30, 4500)).toBe(135_000)
    expect(stockValueCentavos(0, 4500)).toBe(0)
    expect(Number.isInteger(stockValueCentavos(3, 1999))).toBe(true)
  })

  it('formats a signed delta with a true minus sign', () => {
    expect(signedDelta(24)).toBe('+24')
    expect(signedDelta(-4)).toBe('−4')
    expect(signedDelta(0)).toBe('0')
  })
})

describe('day keys', () => {
  it('accepts real calendar days and rejects impossible ones', () => {
    expect(isValidDayKey('2026-12-11')).toBe(true)
    expect(isValidDayKey('2024-02-29')).toBe(true)
    expect(isValidDayKey('2026-02-29')).toBe(false)
    expect(isValidDayKey('2026-02-31')).toBe(false)
    expect(isValidDayKey('2026-13-01')).toBe(false)
    expect(isValidDayKey('2026-1-1')).toBe(false)
    expect(isValidDayKey('')).toBe(false)
  })

  it('maps a day key to local-midnight instants for range filtering', () => {
    expect(dayKeyStartIso('2026-12-11')).toBe(new Date(2026, 11, 11).toISOString())
    expect(dayKeyEndExclusiveIso('2026-12-11')).toBe(new Date(2026, 11, 12).toISOString())
  })
})

describe('inventory schemas', () => {
  it('accepts an empty stock-level filter set', () => {
    expect(inventoryListInputSchema.parse({})).toEqual({})
  })

  it('trims and validates an adjustment', () => {
    const parsed = inventoryAdjustInputSchema.parse({
      productId: '11111111-1111-4111-8111-111111111111',
      type: 'ADJUSTMENT_IN',
      quantity: 24,
      reason: '  Delivery from supplier  ',
    })
    expect(parsed.reason).toBe('Delivery from supplier')
    expect(parsed.expectedStock).toBeUndefined()
  })

  it('rejects a short reason and zero IN quantity', () => {
    const base = {
      productId: '11111111-1111-4111-8111-111111111111',
      type: 'ADJUSTMENT_IN' as const,
      quantity: 1,
      reason: 'ok!',
    }
    expect(inventoryAdjustInputSchema.safeParse({ ...base, reason: 'ab' }).success).toBe(false)
    expect(inventoryAdjustInputSchema.safeParse({ ...base, quantity: 0 }).success).toBe(false)
    expect(inventoryAdjustInputSchema.safeParse({ ...base, quantity: -1 }).success).toBe(false)
  })

  it('accepts a zero-quantity correction and validates the optimistic token', () => {
    const base = {
      productId: '11111111-1111-4111-8111-111111111111',
      type: 'CORRECTION' as const,
      quantity: 0,
      reason: 'Month-end count',
    }
    expect(inventoryAdjustInputSchema.safeParse(base).success).toBe(true)
    expect(inventoryAdjustInputSchema.safeParse({ ...base, expectedStock: 12 }).success).toBe(true)
    expect(inventoryAdjustInputSchema.safeParse({ ...base, expectedStock: -1 }).success).toBe(false)
  })

  it('rejects an impossible movement date filter', () => {
    expect(
      inventoryMovementsInputSchema.safeParse({ from: '2026-02-31' }).success,
    ).toBe(false)
    expect(inventoryMovementsInputSchema.safeParse({ from: '2026-12-01', to: '2026-12-11' }).success).toBe(
      true,
    )
  })

  it('defaults movement paging and caps the page size', () => {
    const parsed = inventoryMovementsInputSchema.parse({})
    expect(parsed.limit).toBe(50)
    expect(parsed.offset).toBe(0)
    expect(inventoryMovementsInputSchema.safeParse({ limit: 101 }).success).toBe(false)
  })
})
