import { describe, expect, it } from 'vitest'
import {
  applyBasisPoints,
  formatCentavos,
  parseMoneyToCentavos,
  roundHalfUp,
} from '../../src/shared/money'

describe('parseMoneyToCentavos', () => {
  it('parses whole pesos', () => {
    expect(parseMoneyToCentavos('120')).toBe(12000)
    expect(parseMoneyToCentavos('45.5')).toBe(4550)
    expect(parseMoneyToCentavos('45.50')).toBe(4550)
  })

  it('accepts a currency symbol and surrounding whitespace', () => {
    expect(parseMoneyToCentavos(' ₱ 1,234.50 ')).toBe(123450)
  })

  it('treats commas as thousands separators only', () => {
    expect(parseMoneyToCentavos('1,234')).toBe(123400)
    expect(parseMoneyToCentavos('12,345.67')).toBe(1234567)
  })

  it('rejects ambiguous or malformed input instead of guessing', () => {
    expect(parseMoneyToCentavos('12,5')).toBeNull()
    expect(parseMoneyToCentavos('1.234,56')).toBeNull()
    expect(parseMoneyToCentavos('1.234')).toBeNull()
    expect(parseMoneyToCentavos('0.005')).toBeNull()
    expect(parseMoneyToCentavos('12.3.4')).toBeNull()
    expect(parseMoneyToCentavos('abc')).toBeNull()
    expect(parseMoneyToCentavos('')).toBeNull()
    expect(parseMoneyToCentavos('   ')).toBeNull()
  })
})

describe('formatCentavos', () => {
  it('formats with the peso sign and two decimals', () => {
    expect(formatCentavos(12000)).toBe('₱120.00')
    expect(formatCentavos(123456)).toBe('₱1,234.56')
    expect(formatCentavos(5)).toBe('₱0.05')
  })

  it('supports a negative sign and plain output', () => {
    expect(formatCentavos(-50)).toBe('−₱0.50')
    expect(formatCentavos(-50, { symbol: false })).toBe('−0.50')
    expect(formatCentavos(12000, { symbol: false })).toBe('120.00')
  })
})

describe('rounding and tax rate helpers', () => {
  it('rounds half up', () => {
    expect(roundHalfUp(1427.5)).toBe(1428)
    expect(roundHalfUp(1427.4)).toBe(1427)
  })

  it('applies basis points without floats in the result', () => {
    expect(applyBasisPoints(28550, 500)).toBe(1428)
    expect(applyBasisPoints(27122, 1200)).toBe(3255)
    expect(applyBasisPoints(10000, 1200)).toBe(1200)
  })
})
