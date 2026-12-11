import { describe, expect, it } from 'vitest'
import {
  MAX_CART_LINES,
} from '../../src/shared/sales'
import {
  addProduct,
  cartItemCount,
  commitQuantityText,
  decrementLine,
  incrementLine,
  productToCartLine,
  reconcileLines,
  removeLine,
  restoreLine,
  setLineQuantity,
} from '../../src/shared/cart'
import type { CartLine } from '../../src/shared/cart'
import type { Product } from '../../src/shared/types'

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p-latte',
    name: 'Iced Latte',
    sku: 'COF-001',
    categoryId: 'c-coffee',
    categoryName: 'Coffee',
    priceCentavos: 12_000,
    costCentavos: 4_500,
    imagePath: null,
    thumbPath: null,
    trackInventory: true,
    stockQty: 10,
    lowStockThreshold: 5,
    isActive: true,
    stockState: 'IN_STOCK',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function lineOf(product: Product, quantity = 1): CartLine {
  return productToCartLine(product, quantity)
}

describe('adding products', () => {
  it('snapshots the product into a cart line', () => {
    const product = makeProduct()
    const result = addProduct([], product)
    expect(result.message).toBeNull()
    expect(result.lines).toHaveLength(1)
    expect(result.lines[0]).toEqual({
      productId: product.id,
      name: 'Iced Latte',
      sku: 'COF-001',
      unitPriceCentavos: 12_000,
      quantity: 1,
      stockAvailable: 10,
      tracked: true,
      imagePath: null,
      thumbPath: null,
    })
  })

  it('increments an existing line instead of creating a duplicate', () => {
    const product = makeProduct()
    const first = addProduct([], product)
    const second = addProduct(first.lines, product)
    expect(second.lines).toHaveLength(1)
    expect(second.lines[0]?.quantity).toBe(2)
  })

  it('stops at the tracked stock level', () => {
    const product = makeProduct({ stockQty: 2 })
    const first = addProduct([], product)
    const second = addProduct(first.lines, product)
    expect(second.lines[0]?.quantity).toBe(2)

    const third = addProduct(second.lines, product)
    expect(third.lines).toBe(second.lines)
    expect(third.message).toBe('Only 2 of Iced Latte in stock.')
  })

  it('refuses an out-of-stock tracked product', () => {
    const result = addProduct([], makeProduct({ stockQty: 0, stockState: 'OUT' }))
    expect(result.lines).toEqual([])
    expect(result.message).toBe('Iced Latte is out of stock.')
  })

  it('lets an untracked product be added even with zero stock', () => {
    const result = addProduct(
      [],
      makeProduct({ trackInventory: false, stockQty: 0, stockState: 'UNTRACKED' }),
    )
    expect(result.message).toBeNull()
    expect(result.lines[0]?.quantity).toBe(1)
  })

  it('caps the number of distinct lines', () => {
    let lines: CartLine[] = []
    for (let index = 0; index < MAX_CART_LINES; index += 1) {
      const result = addProduct(
        lines,
        makeProduct({ id: `p-${index}`, sku: `SKU-${index}`, trackInventory: false }),
      )
      expect(result.message).toBeNull()
      lines = result.lines
    }
    expect(lines).toHaveLength(MAX_CART_LINES)

    const overflow = addProduct(
      lines,
      makeProduct({ id: 'p-overflow', sku: 'SKU-OVERFLOW', trackInventory: false }),
    )
    expect(overflow.lines).toBe(lines)
    expect(overflow.message).toBe(
      `An order can hold at most ${MAX_CART_LINES} different products.`,
    )
  })
})

describe('quantity controls', () => {
  it('increments up to available stock, including the untracked 999 cap', () => {
    const tracked = lineOf(makeProduct({ stockQty: 2 }), 1)
    expect(incrementLine([tracked], tracked.productId).lines[0]?.quantity).toBe(2)
    expect(incrementLine([{ ...tracked, quantity: 2 }], tracked.productId).message).toBe(
      'Only 2 of Iced Latte in stock.',
    )

    const untracked = lineOf(makeProduct({ trackInventory: false, stockQty: 0 }), 998)
    expect(incrementLine([untracked], untracked.productId).lines[0]?.quantity).toBe(999)
    expect(incrementLine([{ ...untracked, quantity: 999 }], untracked.productId).message).toBe(
      'Up to 999 of Iced Latte can be sold in one line.',
    )
  })

  it('decrements by one but never removes the line at 1', () => {
    const line = lineOf(makeProduct(), 3)
    expect(decrementLine([line], line.productId).lines[0]?.quantity).toBe(2)

    const single = lineOf(makeProduct(), 1)
    const lines = [single]
    const result = decrementLine(lines, single.productId)
    expect(result.lines).toBe(lines)
    expect(result.lines[0]?.quantity).toBe(1)
  })

  it('ignores an unknown product', () => {
    const line = lineOf(makeProduct(), 2)
    expect(incrementLine([line], 'missing').message).toBeNull()
    expect(decrementLine([line], 'missing').lines).toEqual([line])
    expect(setLineQuantity([line], 'missing', 5).lines).toEqual([line])
  })

  it('validates a typed quantity against the stock cap', () => {
    const line = lineOf(makeProduct({ stockQty: 4 }), 1)
    expect(setLineQuantity([line], line.productId, 3).lines[0]?.quantity).toBe(3)

    for (const invalid of [0, -1, 1.5, Number.NaN]) {
      const result = setLineQuantity([line], line.productId, invalid)
      expect(result.lines[0]?.quantity).toBe(1)
      expect(result.message).toBe('Enter a whole number of at least 1.')
    }

    expect(setLineQuantity([line], line.productId, 5).message).toBe(
      'Only 4 of Iced Latte in stock.',
    )
    expect(setLineQuantity([{ ...line, stockAvailable: 0 }], line.productId, 1).message).toBe(
      'Iced Latte is out of stock.',
    )
  })

  it('parses typed text, rejecting empty and non-numeric input', () => {
    const line = lineOf(makeProduct(), 1)
    expect(commitQuantityText([line], line.productId, '').message).toBe('Enter a quantity.')
    expect(commitQuantityText([line], line.productId, 'abc').message).toBe(
      'Enter a whole number.',
    )
    expect(commitQuantityText([line], line.productId, '4').lines[0]?.quantity).toBe(4)
  })
})

describe('removing and restoring', () => {
  it('removes a line and returns its snapshot for undo', () => {
    const line = lineOf(makeProduct(), 2)
    const other = lineOf(makeProduct({ id: 'p-cake', name: 'Cake', sku: 'SNK-001' }), 1)
    const result = removeLine([line, other], line.productId)
    expect(result.lines.map((entry) => entry.productId)).toEqual(['p-cake'])
    expect(result.removed?.quantity).toBe(2)

    expect(removeLine(result.lines, line.productId).removed).toBeNull()
  })

  it('restores a snapshot when stock still covers it', () => {
    const line = lineOf(makeProduct({ stockQty: 5 }), 3)
    const result = restoreLine([], line)
    expect(result.message).toBeNull()
    expect(result.lines).toEqual([line])
  })

  it('refuses to restore more than the current stock', () => {
    const line = lineOf(makeProduct({ stockQty: 2 }), 5)
    const result = restoreLine([], line)
    expect(result.lines).toEqual([])
    expect(result.message).toBe('Only 2 of Iced Latte in stock; the line was not restored.')
  })

  it('refuses to restore an out-of-stock or duplicate line', () => {
    const out = lineOf(makeProduct({ stockQty: 0, stockState: 'OUT' }), 1)
    expect(restoreLine([], out).message).toBe(
      'Iced Latte is out of stock; the line was not restored.',
    )

    const existing = lineOf(makeProduct(), 1)
    const lines = [existing]
    const duplicate = restoreLine(lines, existing)
    expect(duplicate.lines).toBe(lines)
    expect(duplicate.lines).toEqual([existing])
    expect(duplicate.message).toBeNull()
  })
})

describe('reconciling with the catalog', () => {
  it('refreshes names, prices and stock in place', () => {
    const original = lineOf(makeProduct(), 2)
    const updated = makeProduct({ name: 'Iced Latte (Large)', priceCentavos: 15_000, stockQty: 8 })

    const result = reconcileLines([original], [updated])
    expect(result.removed).toEqual([])
    expect(result.clamped).toEqual([])
    expect(result.lines[0]).toMatchObject({
      name: 'Iced Latte (Large)',
      unitPriceCentavos: 15_000,
      stockAvailable: 8,
      quantity: 2,
    })
  })

  it('drops archived, missing and zero-stock tracked products', () => {
    const archived = lineOf(makeProduct({ id: 'p-archived', name: 'Archived' }), 1)
    const missing = lineOf(makeProduct({ id: 'p-missing', name: 'Missing' }), 1)
    const soldOut = lineOf(makeProduct({ id: 'p-soldout', name: 'Sold Out', stockQty: 0 }), 1)
    const kept = lineOf(makeProduct({ id: 'p-kept', name: 'Kept' }), 1)

    const result = reconcileLines(
      [archived, missing, soldOut, kept],
      [
        makeProduct({ id: 'p-archived', name: 'Archived', isActive: false }),
        makeProduct({ id: 'p-soldout', name: 'Sold Out', stockQty: 0, stockState: 'OUT' }),
        makeProduct({ id: 'p-kept', name: 'Kept' }),
      ],
    )

    expect(result.removed).toEqual(['Archived', 'Missing', 'Sold Out'])
    expect(result.clamped).toEqual([])
    expect(result.lines.map((line) => line.productId)).toEqual(['p-kept'])
  })

  it('clamps a quantity down to the new stock and keeps untracked lines', () => {
    const tracked = lineOf(makeProduct({ stockQty: 10 }), 6)
    const untracked = lineOf(
      makeProduct({ id: 'p-untracked', name: 'Bag', trackInventory: false, stockQty: 0 }),
      6,
    )

    const result = reconcileLines(
      [tracked, untracked],
      [
        makeProduct({ stockQty: 2, stockState: 'LOW' }),
        makeProduct({ id: 'p-untracked', name: 'Bag', trackInventory: false, stockQty: 0 }),
      ],
    )

    expect(result.removed).toEqual([])
    expect(result.clamped).toEqual(['Iced Latte'])
    expect(result.lines[0]?.quantity).toBe(2)
    expect(result.lines[1]?.quantity).toBe(6)
  })
})

describe('cart item count', () => {
  it('counts units across every line', () => {
    const lines = [lineOf(makeProduct(), 2), lineOf(makeProduct({ id: 'p-cake' }), 3)]
    expect(cartItemCount(lines)).toBe(5)
    expect(cartItemCount([])).toBe(0)
  })
})
