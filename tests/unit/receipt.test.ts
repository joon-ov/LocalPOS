import { describe, expect, it } from 'vitest'
import {
  buildDraftReceipt,
  canViewReceipt,
  receiptFileName,
  receiptStatusFromSale,
  receiptTaxLabel,
} from '../../src/shared/receipt'
import type { DraftReceiptInput } from '../../src/shared/receipt'
import { NO_DISCOUNT } from '../../src/shared/pricing'
import {
  receiptExportInputSchema,
  receiptShowInFolderInputSchema,
  saleGetInputSchema,
} from '../../src/shared/schemas'

function draftInput(overrides: Partial<DraftReceiptInput> = {}): DraftReceiptInput {
  return {
    store: {
      name: 'Corner Cafe',
      address: '12 Mabini St.',
      contact: '0917 000 0000',
      tin: '123-456-789',
      logoPath: '',
      receiptFooter: 'Thank you!',
    },
    createdAt: '2026-12-14T02:30:00.000Z',
    cashierName: 'Cara Cashier',
    paymentMethod: 'CASH',
    amountTenderedCentavos: 20_000,
    changeCentavos: 8_800,
    reference: null,
    items: [{ name: 'Iced Latte', sku: 'SKU-001', quantity: 1, unitPriceCentavos: 11_200 }],
    discount: NO_DISCOUNT,
    tax: { enabled: true, rateBp: 1200, inclusive: false },
    totals: {
      subtotalCentavos: 11_200,
      discountCentavos: 0,
      taxableBaseCentavos: 11_200,
      taxCentavos: 1_344,
      totalCentavos: 12_544,
    },
    ...overrides,
  }
}

describe('receipt status and naming', () => {
  it('maps COMPLETED to PAID and keeps VOIDED', () => {
    expect(receiptStatusFromSale('COMPLETED')).toBe('PAID')
    expect(receiptStatusFromSale('VOIDED')).toBe('VOIDED')
  })

  it('builds a filename from the receipt number and format', () => {
    expect(receiptFileName('INV-20261214-0001', 'pdf')).toBe('INV-20261214-0001.pdf')
    expect(receiptFileName('INV-20261214-0001', 'png')).toBe('INV-20261214-0001.png')
  })
})

describe('receipt tax label', () => {
  it('omits the rate when tax is disabled', () => {
    expect(receiptTaxLabel({ taxRateBp: 0, taxInclusive: false })).toBe('Tax')
  })

  it('renders inclusive and exclusive VAT with the stored rate', () => {
    expect(receiptTaxLabel({ taxRateBp: 1200, taxInclusive: true })).toBe('VAT included (12%)')
    expect(receiptTaxLabel({ taxRateBp: 1200, taxInclusive: false })).toBe('VAT (12%)')
    expect(receiptTaxLabel({ taxRateBp: 1250, taxInclusive: false })).toBe('VAT (12.5%)')
  })
})

describe('receipt visibility (OQ-25)', () => {
  const now = new Date(2026, 11, 14, 18, 0, 0)
  const sameDay = new Date(2026, 11, 14, 9, 0, 0).toISOString()
  const previousDay = new Date(2026, 11, 13, 23, 59, 0).toISOString()

  it('lets Manager and Admin view any sale', () => {
    const other = { cashierId: 'u-other', createdAt: previousDay }
    expect(canViewReceipt('MANAGER', 'u-manager', other, now)).toBe(true)
    expect(canViewReceipt('ADMIN', 'u-admin', other, now)).toBe(true)
  })

  it('lets a Cashier view only their own sale from the current local day', () => {
    expect(canViewReceipt('CASHIER', 'u-cashier', { cashierId: 'u-cashier', createdAt: sameDay }, now)).toBe(
      true,
    )
    expect(
      canViewReceipt('CASHIER', 'u-cashier', { cashierId: 'u-cashier', createdAt: previousDay }, now),
    ).toBe(false)
    expect(
      canViewReceipt('CASHIER', 'u-cashier', { cashierId: 'u-other', createdAt: sameDay }, now),
    ).toBe(false)
  })

  it('denies an unparseable timestamp for a Cashier', () => {
    expect(
      canViewReceipt('CASHIER', 'u-cashier', { cashierId: 'u-cashier', createdAt: 'not-a-date' }, now),
    ).toBe(false)
  })
})

describe('buildDraftReceipt', () => {
  it('marks the draft pending with a DRAFT status', () => {
    const receipt = buildDraftReceipt(draftInput())
    expect(receipt.receiptNo).toBe('Pending')
    expect(receipt.status).toBe('DRAFT')
    expect(receipt.store).toEqual({
      name: 'Corner Cafe',
      address: '12 Mabini St.',
      contact: '0917 000 0000',
      tin: '123-456-789',
      logoPath: '',
    })
    expect(receipt.footer).toBe('Thank you!')
  })

  it('derives line totals from unit price and quantity', () => {
    const receipt = buildDraftReceipt(
      draftInput({
        items: [{ name: 'Cake', sku: 'SKU-002', quantity: 3, unitPriceCentavos: 5_000 }],
      }),
    )
    expect(receipt.items[0]).toEqual({
      name: 'Cake',
      sku: 'SKU-002',
      quantity: 3,
      unitPriceCentavos: 5_000,
      lineTotalCentavos: 15_000,
    })
  })

  it('keeps cash tender/change and omits a reference', () => {
    const receipt = buildDraftReceipt(draftInput({ reference: 'SHOULD-NOT-SHOW' }))
    expect(receipt.payment).toMatchObject({
      method: 'CASH',
      methodLabel: 'Cash',
      amountTenderedCentavos: 20_000,
      changeCentavos: 8_800,
      reference: null,
    })
  })

  it('keeps a non-cash reference and omits cash fields', () => {
    const receipt = buildDraftReceipt(
      draftInput({
        paymentMethod: 'GCASH',
        amountTenderedCentavos: 20_000,
        changeCentavos: 8_800,
        reference: 'GC-1234',
      }),
    )
    expect(receipt.payment).toMatchObject({
      methodLabel: 'GCash',
      amountTenderedCentavos: null,
      changeCentavos: null,
      reference: 'GC-1234',
    })
  })

  it('labels a percentage discount and a fixed one generically', () => {
    expect(
      buildDraftReceipt(
        draftInput({
          discount: { type: 'PERCENT', value: 500 },
          totals: {
            subtotalCentavos: 11_200,
            discountCentavos: 560,
            taxableBaseCentavos: 10_640,
            taxCentavos: 1_277,
            totalCentavos: 11_917,
          },
        }),
      ).totals.discountLabel,
    ).toBe('Discount (5%)')

    expect(
      buildDraftReceipt(
        draftInput({
          discount: { type: 'FIXED', value: 1_000 },
          totals: {
            subtotalCentavos: 11_200,
            discountCentavos: 1_000,
            taxableBaseCentavos: 10_200,
            taxCentavos: 1_224,
            totalCentavos: 11_424,
          },
        }),
      ).totals.discountLabel,
    ).toBe('Discount')
  })

  it('falls back to a generic discount label when nothing was applied', () => {
    const receipt = buildDraftReceipt(
      draftInput({ discount: { type: 'PERCENT', value: 500 }, totals: draftInput().totals }),
    )
    expect(receipt.totals.discountLabel).toBe('Discount')
  })

  it('reflects the tax snapshot including disabled tax', () => {
    expect(buildDraftReceipt(draftInput()).totals).toMatchObject({
      taxRateBp: 1200,
      taxInclusive: false,
    })
    const noTax = buildDraftReceipt(
      draftInput({ tax: { enabled: false, rateBp: 1200, inclusive: true } }),
    )
    expect(noTax.totals).toMatchObject({ taxRateBp: 0, taxInclusive: false })
  })
})

describe('receipt IPC contracts', () => {
  const saleId = '11111111-1111-4111-8111-111111111111'

  it('accepts only a sale id and a known format for export', () => {
    expect(receiptExportInputSchema.safeParse({ saleId, format: 'pdf' }).success).toBe(true)
    expect(receiptExportInputSchema.safeParse({ saleId, format: 'png' }).success).toBe(true)
    expect(receiptExportInputSchema.safeParse({ saleId, format: 'jpg' }).success).toBe(false)
    expect(receiptExportInputSchema.safeParse({ saleId: 'nope', format: 'pdf' }).success).toBe(false)
  })

  it('rejects a renderer-supplied file path (VR-RCPT-06)', () => {
    expect(
      receiptExportInputSchema.safeParse({
        saleId,
        format: 'pdf',
        path: '/tmp/escape.pdf',
      }).success,
    ).toBe(false)
    expect(
      receiptExportInputSchema.safeParse({
        saleId,
        format: 'pdf',
        filePath: '/tmp/escape.pdf',
      }).success,
    ).toBe(false)
  })

  it('requires only a non-empty path for show-in-folder and rejects extras', () => {
    expect(receiptShowInFolderInputSchema.safeParse({ path: '/tmp/a.pdf' }).success).toBe(true)
    expect(receiptShowInFolderInputSchema.safeParse({ path: '' }).success).toBe(false)
    expect(
      receiptShowInFolderInputSchema.safeParse({ path: '/tmp/a.pdf', reveal: true }).success,
    ).toBe(false)
  })

  it('requires a UUID for sales.get', () => {
    expect(saleGetInputSchema.safeParse({ saleId }).success).toBe(true)
    expect(saleGetInputSchema.safeParse({ saleId: 'not-a-uuid' }).success).toBe(false)
    expect(saleGetInputSchema.safeParse({}).success).toBe(false)
  })
})
