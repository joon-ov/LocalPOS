import { describe, expect, it } from 'vitest'
import {
  CASH_MISSING_MESSAGE,
  CASH_TOO_LARGE_MESSAGE,
  MAX_LINE_QUANTITY,
  MAX_PAYMENT_REFERENCE_LENGTH,
  cashShortfallMessage,
  formatReceiptNo,
  lineLimitMessage,
  lineQuantityCap,
  normalizePaymentReference,
  parseQuantityInput,
  paymentReferenceError,
  quantityError,
  receiptDayKey,
} from '../../src/shared/sales'
import { saleFinalizeInputSchema } from '../../src/shared/schemas'
import { MAX_MONEY_CENTAVOS } from '../../src/shared/money'

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_PRODUCT_ID = '22222222-2222-4222-8222-222222222222'

function validSale() {
  return {
    items: [{ productId: PRODUCT_ID, quantity: 1 }],
    discount: { type: 'NONE' as const, value: 0 },
    expected: {
      subtotalCentavos: 10_000,
      discountCentavos: 0,
      taxCentavos: 1_200,
      totalCentavos: 11_200,
    },
    payment: { method: 'CASH' as const, amountTenderedCentavos: 11_200 },
  }
}

describe('receipt numbering', () => {
  it('builds INV-YYYYMMDD-NNNN with a four-digit, minimum-1 sequence', () => {
    expect(formatReceiptNo('20261209', 1)).toBe('INV-20261209-0001')
    expect(formatReceiptNo('20261209', 42)).toBe('INV-20261209-0042')
    expect(formatReceiptNo('20261209', 12_345)).toBe('INV-20261209-12345')
    expect(formatReceiptNo('20261209', 0)).toBe('INV-20261209-0001')
  })

  it('uses the local calendar day, not UTC', () => {
    const localMidnight = new Date(2026, 11, 9, 0, 30, 0)
    expect(receiptDayKey(localMidnight)).toBe('20261209')
  })
})

describe('quantity rules', () => {
  it('parses only positive whole numbers', () => {
    expect(parseQuantityInput('1')).toBe(1)
    expect(parseQuantityInput(' 12 ')).toBe(12)
    for (const invalid of ['', '  ', '0x10', '1.5', '-1', '+2', 'e3', '1e3']) {
      expect(parseQuantityInput(invalid)).toBeNull()
    }
  })

  it('caps tracked lines at available stock and untracked lines at 999', () => {
    expect(lineQuantityCap(true, 7)).toBe(7)
    expect(lineQuantityCap(true, 0)).toBe(0)
    expect(lineQuantityCap(true, -3)).toBe(0)
    expect(lineQuantityCap(true, 5_000)).toBe(MAX_LINE_QUANTITY)
    expect(lineQuantityCap(false, 0)).toBe(MAX_LINE_QUANTITY)
  })

  it('explains invalid typed quantities against the cap', () => {
    expect(quantityError('', 5)).toBe('Enter a quantity.')
    expect(quantityError('abc', 5)).toBe('Enter a whole number.')
    expect(quantityError('0', 5)).toBe('Enter at least 1.')
    expect(quantityError('6', 5)).toBe('Only 5 of this product can be sold in one line.')
    expect(quantityError('1', 0)).toBe('This product is out of stock.')
    expect(quantityError('5', 5)).toBeNull()
  })

  it('writes a line-limit message for both stock modes', () => {
    expect(lineLimitMessage('Latte', true, 2)).toBe('Only 2 of Latte in stock.')
    expect(lineLimitMessage('Latte', true, 0)).toBe('Latte is out of stock.')
    expect(lineLimitMessage('Bag', false, 0)).toBe(
      `Up to ${MAX_LINE_QUANTITY} of Bag can be sold in one line.`,
    )
  })
})

describe('payment references', () => {
  it('trims a reference and treats blank as absent', () => {
    expect(normalizePaymentReference('  REF-1234  ')).toBe('REF-1234')
    expect(normalizePaymentReference('   ')).toBeNull()
    expect(normalizePaymentReference(null)).toBeNull()
    expect(normalizePaymentReference(undefined)).toBeNull()
  })

  it('accepts printable ASCII up to 40 characters', () => {
    expect(paymentReferenceError('')).toBeNull()
    expect(paymentReferenceError('GCash ref. 1234 5678 9012')).toBeNull()
    expect(paymentReferenceError('x'.repeat(MAX_PAYMENT_REFERENCE_LENGTH))).toBeNull()
    expect(paymentReferenceError('x'.repeat(MAX_PAYMENT_REFERENCE_LENGTH + 1))).toBe(
      `Reference must be ${MAX_PAYMENT_REFERENCE_LENGTH} characters or fewer.`,
    )
    expect(paymentReferenceError('line\nbreak')).toBe(
      'Use letters, numbers and standard symbols only.',
    )
    expect(paymentReferenceError('₱100')).toBe('Use letters, numbers and standard symbols only.')
  })
})

describe('cash payment messages', () => {
  it('describes the exact shortfall in pesos', () => {
    expect(cashShortfallMessage(20_000, 13_600)).toBe(
      'Amount is ₱64.00 short of the total.',
    )
    expect(cashShortfallMessage(11_201, 11_200)).toBe('Amount is ₱0.01 short of the total.')
    expect(cashShortfallMessage(100, 0)).toBe('Amount is ₱1.00 short of the total.')
  })

  it('exports the approved missing and too-large copy', () => {
    expect(CASH_MISSING_MESSAGE).toBe('Enter the amount the customer gave.')
    expect(CASH_TOO_LARGE_MESSAGE).toBe('That amount looks too large. Check the entry.')
  })
})

describe('sale finalize contract', () => {
  it('accepts a minimal cash sale', () => {
    expect(saleFinalizeInputSchema.safeParse(validSale()).success).toBe(true)
  })

  it('refuses an empty cart, so no sale can complete without a line', () => {
    const result = saleFinalizeInputSchema.safeParse({ ...validSale(), items: [] })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('Add at least one product.')
    }
  })

  it('refuses duplicate product lines and invalid quantities', () => {
    const duplicate = saleFinalizeInputSchema.safeParse({
      ...validSale(),
      items: [
        { productId: PRODUCT_ID, quantity: 1 },
        { productId: PRODUCT_ID, quantity: 2 },
      ],
    })
    expect(duplicate.success).toBe(false)

    for (const quantity of [0, -1, 1.5, MAX_LINE_QUANTITY + 1]) {
      expect(
        saleFinalizeInputSchema.safeParse({
          ...validSale(),
          items: [
            { productId: PRODUCT_ID, quantity },
            { productId: OTHER_PRODUCT_ID, quantity: 1 },
          ],
        }).success,
      ).toBe(false)
    }
  })

  it('refuses an out-of-range discount and a mismatched NONE value', () => {
    expect(
      saleFinalizeInputSchema.safeParse({
        ...validSale(),
        discount: { type: 'PERCENT', value: 10_001 },
      }).success,
    ).toBe(false)
    expect(
      saleFinalizeInputSchema.safeParse({
        ...validSale(),
        discount: { type: 'NONE', value: 500 },
      }).success,
    ).toBe(false)
  })

  it('requires a tendered amount for cash and validates non-cash references', () => {
    const missingCash = saleFinalizeInputSchema.safeParse({
      ...validSale(),
      payment: { method: 'CASH' },
    })
    expect(missingCash.success).toBe(false)
    if (!missingCash.success) {
      expect(missingCash.error.issues[0]?.message).toBe(CASH_MISSING_MESSAGE)
    }

    expect(
      saleFinalizeInputSchema.safeParse({
        ...validSale(),
        payment: { method: 'GCASH', reference: 'x'.repeat(41) },
      }).success,
    ).toBe(false)

    expect(
      saleFinalizeInputSchema.safeParse({
        ...validSale(),
        payment: { method: 'GCASH', reference: 'bad\nref' },
      }).success,
    ).toBe(false)

    expect(
      saleFinalizeInputSchema.safeParse({
        ...validSale(),
        payment: { method: 'GCASH', reference: '  REF-1234  ' },
      }).success,
    ).toBe(true)
  })

  it('caps cash above the maximum money value with the approved copy', () => {
    const tooLarge = saleFinalizeInputSchema.safeParse({
      ...validSale(),
      payment: { method: 'CASH', amountTenderedCentavos: MAX_MONEY_CENTAVOS + 1 },
    })
    expect(tooLarge.success).toBe(false)
    if (!tooLarge.success) {
      expect(tooLarge.error.issues[0]?.message).toBe(CASH_TOO_LARGE_MESSAGE)
    }
    expect(
      saleFinalizeInputSchema.safeParse({
        ...validSale(),
        payment: { method: 'CASH', amountTenderedCentavos: MAX_MONEY_CENTAVOS },
      }).success,
    ).toBe(true)
  })

  it('accepts a non-cash payment with no reference (OQ-24)', () => {
    for (const method of ['GCASH', 'MAYA', 'CARD'] as const) {
      expect(
        saleFinalizeInputSchema.safeParse({
          ...validSale(),
          payment: { method },
        }).success,
      ).toBe(true)
    }
  })
})
