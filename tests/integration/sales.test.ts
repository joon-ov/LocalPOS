import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { migrate } from '../../src/main/db/migrate'
import { SETTING_KEYS } from '../../src/shared/constants'
import { AppError } from '../../src/shared/errors'
import { UNCATEGORIZED_CATEGORY_ID } from '../../src/shared/products'
import { formatReceiptNo, receiptDayKey } from '../../src/shared/sales'
import type { SaleFinalizeInput } from '../../src/shared/schemas'
import type { Product } from '../../src/shared/types'
import type { Actor } from '../../src/main/services/actor'
import { AuditService } from '../../src/main/services/audit.service'
import { ImageService } from '../../src/main/services/image.service'
import type { ImageTranscoder } from '../../src/main/services/image.service'
import { ProductService } from '../../src/main/services/product.service'
import { SaleService } from '../../src/main/services/sale.service'
import type { SaleActor } from '../../src/main/services/sale.service'
import { SettingsService } from '../../src/main/services/settings.service'

const ACTOR: Actor = { id: 'u-admin', username: 'admin' }
const ADMIN: SaleActor = {
  id: 'u-admin',
  username: 'admin',
  fullName: 'Ana Admin',
  role: 'ADMIN',
}
const MANAGER: SaleActor = {
  id: 'u-manager',
  username: 'manager',
  fullName: 'Mia Manager',
  role: 'MANAGER',
}
const CASHIER: SaleActor = {
  id: 'u-cashier',
  username: 'cashier',
  fullName: 'Cara Cashier',
  role: 'CASHIER',
}

const unusedTranscoder: ImageTranscoder = {
  transcode: () => Promise.reject(new Error('not used')),
}

interface SaleRow {
  receipt_no: string
  cashier_id: string
  cashier_name: string
  subtotal_centavos: number
  discount_type: string
  discount_value: number
  discount_centavos: number
  tax_rate_bp: number
  tax_inclusive: number
  tax_centavos: number
  total_centavos: number
  item_count: number
  payment_method: string
  status: string
  amount_tendered_centavos: number | null
  change_centavos: number | null
  payment_reference: string | null
}

interface SaleItemRow {
  product_id: string
  product_name: string
  sku: string
  unit_price_centavos: number
  quantity: number
  line_total_centavos: number
  position: number
}

interface MovementRow {
  product_id: string
  type: string
  quantity_delta: number
  stock_before: number
  stock_after: number
  reference_type: string | null
  reference_id: string | null
}

interface AuditRow {
  action: string
  entity: string | null
  entity_id: string | null
  details: string | null
}

let db: DatabasePort
let settings: SettingsService
let audit: AuditService
let products: ProductService
let sales: SaleService
let skuSeq = 0

function capture(fn: () => unknown): AppError {
  try {
    fn()
  } catch (error) {
    if (error instanceof AppError) return error
    throw error
  }
  throw new Error('Expected an AppError')
}

function insertUser(id: string, role: 'ADMIN' | 'MANAGER' | 'CASHIER'): void {
  db.prepare(
    `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
       must_change_password, is_active, failed_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'x', 0, 1, 0, 'now', 'now')`,
  ).run(id, id, id, id, role)
}

interface ProductOptions {
  name?: string
  priceCentavos?: number
  initialStock?: number
  trackInventory?: boolean
}

function createProduct(options: ProductOptions = {}): Product {
  skuSeq += 1
  return products.create(
    {
      name: options.name ?? 'Iced Latte',
      sku: `SKU-${String(skuSeq).padStart(3, '0')}`,
      categoryId: UNCATEGORIZED_CATEGORY_ID,
      priceCentavos: options.priceCentavos ?? 12_000,
      costCentavos: 4_000,
      initialStock: options.initialStock ?? 10,
      lowStockThreshold: 5,
      trackInventory: options.trackInventory ?? true,
      isActive: true,
    },
    ACTOR,
  )
}

function noDiscount(): SaleFinalizeInput['discount'] {
  return { type: 'NONE', value: 0 }
}

function cashSale(
  items: SaleFinalizeInput['items'],
  expected: SaleFinalizeInput['expected'],
  amountTenderedCentavos: number,
): SaleFinalizeInput {
  return {
    items,
    discount: noDiscount(),
    expected,
    payment: { method: 'CASH', amountTenderedCentavos },
  }
}

function getSale(saleId: string): SaleRow {
  const row = db.prepare('SELECT * FROM sales WHERE id = ?').get<SaleRow>(saleId)
  if (!row) throw new Error(`Sale ${saleId} was not persisted`)
  return row
}

function saleCount(): number {
  return Number(
    db.prepare('SELECT COUNT(*) AS total FROM sales').get<{ total: number }>()?.total ?? 0,
  )
}

function saleItems(saleId: string): SaleItemRow[] {
  return db
    .prepare(
      `SELECT product_id, product_name, sku, unit_price_centavos, quantity,
              line_total_centavos, position
         FROM sale_items WHERE sale_id = ? ORDER BY position`,
    )
    .all<SaleItemRow>(saleId)
}

function saleMovements(saleId: string): MovementRow[] {
  return db
    .prepare(
      `SELECT product_id, type, quantity_delta, stock_before, stock_after, reference_type,
              reference_id
         FROM inventory_movements
        WHERE reference_id = ? AND reference_type = 'SALE'
        ORDER BY product_id, created_at`,
    )
    .all<MovementRow>(saleId)
}

function stockQty(productId: string): number {
  return Number(
    db.prepare('SELECT stock_qty FROM products WHERE id = ?').get<{ stock_qty: number }>(productId)
      ?.stock_qty ?? 0,
  )
}

function saleMovementCount(productId: string): number {
  return Number(
    db
      .prepare(
        `SELECT COUNT(*) AS total FROM inventory_movements
          WHERE product_id = ? AND type = 'SALE'`,
      )
      .get<{ total: number }>(productId)?.total ?? 0,
  )
}

beforeEach(() => {
  skuSeq = 0
  db = openDatabase(':memory:')
  migrate(db)
  settings = new SettingsService(db)
  audit = new AuditService(db)
  const images = new ImageService(mkdtempSync(join(tmpdir(), 'pos-sales-')), unusedTranscoder)
  products = new ProductService(db, settings, audit, images)
  sales = new SaleService(db, settings, audit)
  insertUser(ADMIN.id, 'ADMIN')
  insertUser(MANAGER.id, 'MANAGER')
  insertUser(CASHIER.id, 'CASHIER')
})

afterEach(() => {
  db.close()
})

describe('sales context', () => {
  it('reports the store profile, tax config and role-based discount cap', () => {
    expect(sales.context('CASHIER')).toEqual({
      store: {
        name: 'My Store',
        address: '',
        contact: '',
        tin: '',
        receiptFooter: 'Thank you for your purchase!',
      },
      tax: { enabled: true, rateBp: 1200, inclusive: false },
      discountCapPercent: 10,
    })
    expect(sales.context('MANAGER').discountCapPercent).toBeNull()
    expect(sales.context('ADMIN').discountCapPercent).toBeNull()
  })

  it('reflects settings changes', () => {
    settings.set(SETTING_KEYS.storeName, 'Corner Cafe')
    settings.set(SETTING_KEYS.storeTin, '123-456-789')
    settings.set(SETTING_KEYS.taxInclusive, 'true')
    settings.set(SETTING_KEYS.maxCashierDiscountPercent, '5')

    const context = sales.context('CASHIER')
    expect(context.store.name).toBe('Corner Cafe')
    expect(context.store.tin).toBe('123-456-789')
    expect(context.tax).toEqual({ enabled: true, rateBp: 1200, inclusive: true })
    expect(context.discountCapPercent).toBe(5)
  })
})

describe('finalizing a cash sale', () => {
  it('writes the sale, snapshots lines, deducts stock, ledgers and audits atomically', () => {
    const latte = createProduct({ name: 'Iced Latte', priceCentavos: 12_000, initialStock: 10 })
    const cake = createProduct({ name: 'Cake', priceCentavos: 5_000, initialStock: 5 })

    const result = sales.finalize(
      cashSale(
        [
          { productId: latte.id, quantity: 2 },
          { productId: cake.id, quantity: 1 },
        ],
        {
          subtotalCentavos: 29_000,
          discountCentavos: 0,
          taxCentavos: 3_480,
          totalCentavos: 32_480,
        },
        40_000,
      ),
      ADMIN,
    )

    expect(result).toMatchObject({
      subtotalCentavos: 29_000,
      discountCentavos: 0,
      taxCentavos: 3_480,
      totalCentavos: 32_480,
      itemCount: 3,
      changeCentavos: 7_520,
    })
    expect(result.receiptNo).toBe(formatReceiptNo(receiptDayKey(), 1))

    expect(getSale(result.saleId)).toMatchObject({
      receipt_no: result.receiptNo,
      cashier_id: ADMIN.id,
      cashier_name: 'Ana Admin',
      subtotal_centavos: 29_000,
      discount_type: 'NONE',
      discount_value: 0,
      discount_centavos: 0,
      tax_rate_bp: 1200,
      tax_inclusive: 0,
      tax_centavos: 3_480,
      total_centavos: 32_480,
      item_count: 3,
      payment_method: 'CASH',
      status: 'COMPLETED',
      amount_tendered_centavos: 40_000,
      change_centavos: 7_520,
      payment_reference: null,
    })

    expect(saleItems(result.saleId)).toEqual([
      {
        product_id: latte.id,
        product_name: 'Iced Latte',
        sku: latte.sku,
        unit_price_centavos: 12_000,
        quantity: 2,
        line_total_centavos: 24_000,
        position: 1,
      },
      {
        product_id: cake.id,
        product_name: 'Cake',
        sku: cake.sku,
        unit_price_centavos: 5_000,
        quantity: 1,
        line_total_centavos: 5_000,
        position: 2,
      },
    ])

    expect(stockQty(latte.id)).toBe(8)
    expect(stockQty(cake.id)).toBe(4)

    expect(saleMovements(result.saleId)).toHaveLength(2)
    expect(saleMovements(result.saleId).find((row) => row.product_id === latte.id)).toEqual({
      product_id: latte.id,
      type: 'SALE',
      quantity_delta: -2,
      stock_before: 10,
      stock_after: 8,
      reference_type: 'SALE',
      reference_id: result.saleId,
    })
    expect(saleMovements(result.saleId).find((row) => row.product_id === cake.id)).toEqual({
      product_id: cake.id,
      type: 'SALE',
      quantity_delta: -1,
      stock_before: 5,
      stock_after: 4,
      reference_type: 'SALE',
      reference_id: result.saleId,
    })

    const auditRow = db
      .prepare(
        `SELECT action, entity, entity_id, details FROM audit_log WHERE action = 'SALE_CREATED'`,
      )
      .get<AuditRow>()
    expect(auditRow).toMatchObject({
      action: 'SALE_CREATED',
      entity: 'sale',
      entity_id: result.saleId,
    })
    const details = JSON.parse(auditRow?.details ?? '{}') as Record<string, unknown>
    expect(details).toMatchObject({
      receiptNo: result.receiptNo,
      cashierName: 'Ana Admin',
      itemCount: 3,
      totalCentavos: 32_480,
      paymentMethod: 'CASH',
      amountTenderedCentavos: 40_000,
      changeCentavos: 7_520,
    })
    expect(details.lines).toHaveLength(2)
  })

  it('accepts an exact tender with zero change', () => {
    const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const result = sales.finalize(
      cashSale(
        [{ productId: product.id, quantity: 1 }],
        {
          subtotalCentavos: 10_000,
          discountCentavos: 0,
          taxCentavos: 1_200,
          totalCentavos: 11_200,
        },
        11_200,
      ),
      CASHIER,
    )
    expect(result.changeCentavos).toBe(0)
  })

  it('rejects cash below the total without writing anything', () => {
    const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const error = capture(() =>
      sales.finalize(
        cashSale(
          [{ productId: product.id, quantity: 1 }],
          {
            subtotalCentavos: 10_000,
            discountCentavos: 0,
            taxCentavos: 1_200,
            totalCentavos: 11_200,
          },
          11_199,
        ),
        ADMIN,
      ),
    )

    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fields?.['payment.amountTenderedCentavos']).toBe(
      'Amount is ₱0.01 short of the total.',
    )
    expect(saleCount()).toBe(0)
    expect(stockQty(product.id)).toBe(5)
    expect(saleMovementCount(product.id)).toBe(0)
  })
})

describe('non-cash payments', () => {
  it.each(['GCASH', 'MAYA', 'CARD'] as const)(
    'records a %s payment with a normalized reference',
    (method) => {
      const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })
      const result = sales.finalize(
        {
          items: [{ productId: product.id, quantity: 1 }],
          discount: noDiscount(),
          expected: {
            subtotalCentavos: 10_000,
            discountCentavos: 0,
            taxCentavos: 1_200,
            totalCentavos: 11_200,
          },
          payment: { method, reference: '  REF-1234  ' },
        },
        ADMIN,
      )

      expect(result.changeCentavos).toBeNull()
      expect(getSale(result.saleId)).toMatchObject({
        payment_method: method,
        payment_reference: 'REF-1234',
        amount_tendered_centavos: null,
        change_centavos: null,
      })
    },
  )

  it('stores no reference when it is omitted or blank', () => {
    const first = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const second = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const expected = {
      subtotalCentavos: 10_000,
      discountCentavos: 0,
      taxCentavos: 1_200,
      totalCentavos: 11_200,
    }

    const without = sales.finalize(
      {
        items: [{ productId: first.id, quantity: 1 }],
        discount: noDiscount(),
        expected,
        payment: { method: 'GCASH' },
      },
      ADMIN,
    )
    const blank = sales.finalize(
      {
        items: [{ productId: second.id, quantity: 1 }],
        discount: noDiscount(),
        expected,
        payment: { method: 'CARD', reference: '   ' },
      },
      ADMIN,
    )

    expect(getSale(without.saleId).payment_reference).toBeNull()
    expect(getSale(blank.saleId).payment_reference).toBeNull()
  })
})

describe('tax configuration', () => {
  it('stores inclusive tax metadata and keeps the total equal to the base', () => {
    settings.set(SETTING_KEYS.taxInclusive, 'true')
    const product = createProduct({ priceCentavos: 11_200, initialStock: 5 })

    const result = sales.finalize(
      {
        items: [{ productId: product.id, quantity: 1 }],
        discount: noDiscount(),
        expected: {
          subtotalCentavos: 11_200,
          discountCentavos: 0,
          taxCentavos: 1_200,
          totalCentavos: 11_200,
        },
        payment: { method: 'GCASH' },
      },
      ADMIN,
    )

    expect(result).toMatchObject({ taxCentavos: 1_200, totalCentavos: 11_200 })
    expect(getSale(result.saleId)).toMatchObject({ tax_rate_bp: 1200, tax_inclusive: 1 })
  })

  it('records no tax when tax is disabled', () => {
    settings.set(SETTING_KEYS.taxEnabled, 'false')
    const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })

    const result = sales.finalize(
      {
        items: [{ productId: product.id, quantity: 1 }],
        discount: noDiscount(),
        expected: {
          subtotalCentavos: 10_000,
          discountCentavos: 0,
          taxCentavos: 0,
          totalCentavos: 10_000,
        },
        payment: { method: 'GCASH' },
      },
      ADMIN,
    )

    expect(result.taxCentavos).toBe(0)
    expect(getSale(result.saleId)).toMatchObject({ tax_rate_bp: 0, tax_inclusive: 0 })
  })
})

describe('discounts', () => {
  it('applies a percent discount before tax', () => {
    const product = createProduct({ priceCentavos: 12_000, initialStock: 5 })
    const result = sales.finalize(
      {
        items: [{ productId: product.id, quantity: 2 }],
        discount: { type: 'PERCENT', value: 1_000 },
        expected: {
          subtotalCentavos: 24_000,
          discountCentavos: 2_400,
          taxCentavos: 2_592,
          totalCentavos: 24_192,
        },
        payment: { method: 'GCASH' },
      },
      ADMIN,
    )

    expect(result).toMatchObject({ discountCentavos: 2_400, totalCentavos: 24_192 })
    expect(getSale(result.saleId)).toMatchObject({
      discount_type: 'PERCENT',
      discount_value: 1_000,
      discount_centavos: 2_400,
    })
  })

  it('applies a fixed discount before tax', () => {
    const product = createProduct({ priceCentavos: 12_000, initialStock: 5 })
    const result = sales.finalize(
      {
        items: [{ productId: product.id, quantity: 2 }],
        discount: { type: 'FIXED', value: 5_000 },
        expected: {
          subtotalCentavos: 24_000,
          discountCentavos: 5_000,
          taxCentavos: 2_280,
          totalCentavos: 21_280,
        },
        payment: { method: 'GCASH' },
      },
      ADMIN,
    )

    expect(result).toMatchObject({ discountCentavos: 5_000, totalCentavos: 21_280 })
    expect(getSale(result.saleId)).toMatchObject({
      discount_type: 'FIXED',
      discount_value: 5_000,
      discount_centavos: 5_000,
    })
  })

  it('rejects a fixed discount above the subtotal', () => {
    const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const error = capture(() =>
      sales.finalize(
        {
          items: [{ productId: product.id, quantity: 1 }],
          discount: { type: 'FIXED', value: 20_000 },
          expected: {
            subtotalCentavos: 10_000,
            discountCentavos: 10_000,
            taxCentavos: 0,
            totalCentavos: 0,
          },
          payment: { method: 'GCASH' },
        },
        ADMIN,
      ),
    )

    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fields?.['discount.value']).toBe('The discount cannot exceed the subtotal.')
    expect(saleCount()).toBe(0)
  })
})

describe('cashier discount cap', () => {
  it('allows a discount exactly at the cap', () => {
    const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const result = sales.finalize(
      {
        items: [{ productId: product.id, quantity: 1 }],
        discount: { type: 'PERCENT', value: 1_000 },
        expected: {
          subtotalCentavos: 10_000,
          discountCentavos: 1_000,
          taxCentavos: 1_080,
          totalCentavos: 10_080,
        },
        payment: { method: 'GCASH' },
      },
      CASHIER,
    )
    expect(result.discountCentavos).toBe(1_000)
  })

  it('blocks a cashier above the cap but allows a manager', () => {
    const cashierProduct = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const managerProduct = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const input = (productId: string): SaleFinalizeInput => ({
      items: [{ productId, quantity: 1 }],
      discount: { type: 'PERCENT', value: 1_500 },
      expected: {
        subtotalCentavos: 10_000,
        discountCentavos: 1_500,
        taxCentavos: 1_020,
        totalCentavos: 9_520,
      },
      payment: { method: 'GCASH' },
    })

    const error = capture(() => sales.finalize(input(cashierProduct.id), CASHIER))
    expect(error.code).toBe('DISCOUNT_LIMIT')
    expect(error.message).toBe('Discounts above 10% need a manager.')
    expect(saleCount()).toBe(0)
    expect(stockQty(cashierProduct.id)).toBe(5)

    const result = sales.finalize(input(managerProduct.id), MANAGER)
    expect(result.discountCentavos).toBe(1_500)
    expect(saleCount()).toBe(1)
  })

  it('uses the configured cap', () => {
    settings.set(SETTING_KEYS.maxCashierDiscountPercent, '5')
    const allowed = createProduct({ priceCentavos: 100_000, initialStock: 5 })
    const blocked = createProduct({ priceCentavos: 100_000, initialStock: 5 })

    const error = capture(() =>
      sales.finalize(
        {
          items: [{ productId: blocked.id, quantity: 1 }],
          discount: { type: 'PERCENT', value: 600 },
          expected: {
            subtotalCentavos: 100_000,
            discountCentavos: 6_000,
            taxCentavos: 11_280,
            totalCentavos: 105_280,
          },
          payment: { method: 'GCASH' },
        },
        CASHIER,
      ),
    )
    expect(error.code).toBe('DISCOUNT_LIMIT')
    expect(error.message).toBe('Discounts above 5% need a manager.')

    const result = sales.finalize(
      {
        items: [{ productId: allowed.id, quantity: 1 }],
        discount: { type: 'PERCENT', value: 500 },
        expected: {
          subtotalCentavos: 100_000,
          discountCentavos: 5_000,
          taxCentavos: 11_400,
          totalCentavos: 106_400,
        },
        payment: { method: 'GCASH' },
      },
      CASHIER,
    )
    expect(result.discountCentavos).toBe(5_000)
  })
})

describe('stale carts', () => {
  const expected = {
    subtotalCentavos: 10_000,
    discountCentavos: 0,
    taxCentavos: 1_200,
    totalCentavos: 11_200,
  }

  it('rejects a sale when the price changed since the cart was priced', () => {
    const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    db.prepare('UPDATE products SET price_centavos = ? WHERE id = ?').run(12_000, product.id)

    const error = capture(() =>
      sales.finalize(
        {
          items: [{ productId: product.id, quantity: 1 }],
          discount: noDiscount(),
          expected,
          payment: { method: 'GCASH' },
        },
        ADMIN,
      ),
    )

    expect(error.code).toBe('CART_STALE')
    expect(error.message).toBe(
      'Some items changed since they were added. Refresh the cart and try again.',
    )
    expect(saleCount()).toBe(0)
    expect(stockQty(product.id)).toBe(5)
  })

  it('rejects archived products and unknown products', () => {
    const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    db.prepare('UPDATE products SET is_active = 0 WHERE id = ?').run(product.id)

    expect(
      capture(() =>
        sales.finalize(
          {
            items: [{ productId: product.id, quantity: 1 }],
            discount: noDiscount(),
            expected,
            payment: { method: 'GCASH' },
          },
          ADMIN,
        ),
      ).code,
    ).toBe('CART_STALE')

    expect(
      capture(() =>
        sales.finalize(
          {
            items: [{ productId: '00000000-0000-4000-8000-000000000000', quantity: 1 }],
            discount: noDiscount(),
            expected,
            payment: { method: 'GCASH' },
          },
          ADMIN,
        ),
      ).code,
    ).toBe('CART_STALE')
    expect(saleCount()).toBe(0)
  })

  it('rejects mismatched expected totals even when the price is unchanged', () => {
    const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const error = capture(() =>
      sales.finalize(
        {
          items: [{ productId: product.id, quantity: 1 }],
          discount: noDiscount(),
          expected: { ...expected, totalCentavos: 11_199 },
          payment: { method: 'GCASH' },
        },
        ADMIN,
      ),
    )
    expect(error.code).toBe('CART_STALE')
    expect(saleCount()).toBe(0)
  })
})

describe('stock checks', () => {
  it('rejects a line above the available stock with a field error', () => {
    const product = createProduct({ name: 'Iced Latte', priceCentavos: 10_000, initialStock: 2 })
    const error = capture(() =>
      sales.finalize(
        {
          items: [{ productId: product.id, quantity: 3 }],
          discount: noDiscount(),
          expected: {
            subtotalCentavos: 30_000,
            discountCentavos: 0,
            taxCentavos: 3_600,
            totalCentavos: 33_600,
          },
          payment: { method: 'GCASH' },
        },
        ADMIN,
      ),
    )

    expect(error.code).toBe('INSUFFICIENT_STOCK')
    expect(error.fields?.[product.id]).toBe('Only 2 of Iced Latte left in stock.')
    expect(saleCount()).toBe(0)
    expect(stockQty(product.id)).toBe(2)
    expect(saleMovementCount(product.id)).toBe(0)
  })

  it('reports an out-of-stock product', () => {
    const product = createProduct({ name: 'Cake', priceCentavos: 5_000, initialStock: 0 })
    const error = capture(() =>
      sales.finalize(
        {
          items: [{ productId: product.id, quantity: 1 }],
          discount: noDiscount(),
          expected: {
            subtotalCentavos: 5_000,
            discountCentavos: 0,
            taxCentavos: 600,
            totalCentavos: 5_600,
          },
          payment: { method: 'GCASH' },
        },
        ADMIN,
      ),
    )
    expect(error.code).toBe('INSUFFICIENT_STOCK')
    expect(error.fields?.[product.id]).toBe('Cake is out of stock.')
  })

  it('does not deduct or ledger untracked products', () => {
    const product = createProduct({
      name: 'Paper Bag',
      priceCentavos: 3_000,
      trackInventory: false,
    })
    const result = sales.finalize(
      {
        items: [{ productId: product.id, quantity: 5 }],
        discount: noDiscount(),
        expected: {
          subtotalCentavos: 15_000,
          discountCentavos: 0,
          taxCentavos: 1_800,
          totalCentavos: 16_800,
        },
        payment: { method: 'GCASH' },
      },
      ADMIN,
    )

    expect(result.itemCount).toBe(5)
    expect(stockQty(product.id)).toBe(0)
    expect(saleMovementCount(product.id)).toBe(0)
  })
})

describe('large orders', () => {
  it('persists a 50-line sale atomically with one movement per tracked line', () => {
    const productsInSale = Array.from({ length: 50 }, (_, index) =>
      createProduct({
        name: `Item ${String(index + 1).padStart(2, '0')}`,
        priceCentavos: 10_000,
        initialStock: 1,
      }),
    )

    const result = sales.finalize(
      {
        items: productsInSale.map((product) => ({ productId: product.id, quantity: 1 })),
        discount: noDiscount(),
        expected: {
          subtotalCentavos: 500_000,
          discountCentavos: 0,
          taxCentavos: 60_000,
          totalCentavos: 560_000,
        },
        payment: { method: 'GCASH' },
      },
      ADMIN,
    )

    expect(result.itemCount).toBe(50)
    expect(result.totalCentavos).toBe(560_000)
    expect(saleItems(result.saleId)).toHaveLength(50)
    expect(getSale(result.saleId).item_count).toBe(50)
    for (const product of productsInSale) {
      expect(stockQty(product.id)).toBe(0)
      expect(saleMovementCount(product.id)).toBe(1)
    }
  })
})

describe('receipt numbering', () => {
  it('allocates a unique per-day sequence and ignores failed attempts', () => {
    const first = createProduct({ priceCentavos: 10_000, initialStock: 10 })
    const second = createProduct({ priceCentavos: 10_000, initialStock: 10 })
    const expected = {
      subtotalCentavos: 10_000,
      discountCentavos: 0,
      taxCentavos: 1_200,
      totalCentavos: 11_200,
    }

    // A stale rejection happens before allocation.
    capture(() =>
      sales.finalize(
        {
          items: [{ productId: first.id, quantity: 1 }],
          discount: noDiscount(),
          expected: { ...expected, totalCentavos: 1 },
          payment: { method: 'GCASH' },
        },
        ADMIN,
      ),
    )

    // An insufficient-stock rejection also happens before allocation.
    capture(() =>
      sales.finalize(
        {
          items: [{ productId: first.id, quantity: 11 }],
          discount: noDiscount(),
          expected: { ...expected, subtotalCentavos: 110_000, taxCentavos: 13_200, totalCentavos: 123_200 },
          payment: { method: 'GCASH' },
        },
        ADMIN,
      ),
    )

    const one = sales.finalize(
      {
        items: [{ productId: first.id, quantity: 1 }],
        discount: noDiscount(),
        expected,
        payment: { method: 'GCASH' },
      },
      ADMIN,
    )
    const two = sales.finalize(
      {
        items: [{ productId: second.id, quantity: 1 }],
        discount: noDiscount(),
        expected,
        payment: { method: 'GCASH' },
      },
      ADMIN,
    )

    const day = receiptDayKey()
    expect(one.receiptNo).toBe(formatReceiptNo(day, 1))
    expect(two.receiptNo).toBe(formatReceiptNo(day, 2))
    expect(one.receiptNo).not.toBe(two.receiptNo)
  })
})

describe('sales.get and the receipt projection', () => {
  function sealedSale(actor: SaleActor = ADMIN, reference: string | null = null) {
    const product = createProduct({ priceCentavos: 10_000, initialStock: 5 })
    const result = sales.finalize(
      {
        items: [{ productId: product.id, quantity: 2 }],
        discount: noDiscount(),
        expected: {
          subtotalCentavos: 20_000,
          discountCentavos: 0,
          taxCentavos: 2_400,
          totalCentavos: 22_400,
        },
        payment:
          reference === null
            ? { method: 'CASH', amountTenderedCentavos: 25_000 }
            : { method: 'GCASH', reference },
      },
      actor,
    )
    return { product, result }
  }

  it('returns the sale, its items and the receipt projection', () => {
    const { product, result } = sealedSale(ADMIN, 'GC-1234')
    const detail = sales.get(result.saleId, ADMIN)

    expect(detail).toMatchObject({
      id: result.saleId,
      receiptNo: result.receiptNo,
      status: 'COMPLETED',
      cashierName: 'Ana Admin',
      subtotalCentavos: 20_000,
      discountCentavos: 0,
      taxCentavos: 2_400,
      totalCentavos: 22_400,
      itemCount: 2,
      paymentMethod: 'GCASH',
      amountTenderedCentavos: null,
      changeCentavos: null,
      paymentReference: 'GC-1234',
      void: null,
    })
    expect(detail.items).toEqual([
      {
        productId: product.id,
        name: 'Iced Latte',
        sku: 'SKU-001',
        quantity: 2,
        unitPriceCentavos: 10_000,
        lineTotalCentavos: 20_000,
        position: 1,
      },
    ])

    expect(detail.receipt.status).toBe('PAID')
    expect(detail.receipt.receiptNo).toBe(result.receiptNo)
    expect(detail.receipt.store).toMatchObject({ name: 'My Store' })
    expect(detail.receipt.totals).toMatchObject({
      subtotalCentavos: 20_000,
      taxRateBp: 1200,
      taxInclusive: false,
      totalCentavos: 22_400,
    })
    expect(detail.receipt.payment).toMatchObject({
      method: 'GCASH',
      methodLabel: 'GCash',
      reference: 'GC-1234',
    })
    expect(detail.receipt.items).toHaveLength(1)
    expect(detail.receipt.footer).toBe('Thank you for your purchase!')
    // `receipt()` is the same projection, not a second source.
    expect(sales.receipt(result.saleId, ADMIN)).toEqual(detail.receipt)
  })

  it('renders only immutable snapshots after the product is renamed and repriced', () => {
    const { product, result } = sealedSale()
    products.update(
      {
        id: product.id,
        name: 'Renamed Latte',
        sku: 'SKU-999',
        categoryId: UNCATEGORIZED_CATEGORY_ID,
        priceCentavos: 99_000,
        costCentavos: 4_000,
        lowStockThreshold: 5,
        trackInventory: true,
        isActive: true,
      },
      ACTOR,
    )

    const detail = sales.get(result.saleId, ADMIN)
    expect(detail.items[0]).toMatchObject({
      name: 'Iced Latte',
      sku: 'SKU-001',
      unitPriceCentavos: 10_000,
      lineTotalCentavos: 20_000,
    })
    expect(detail.receipt.items[0]).toMatchObject({
      name: 'Iced Latte',
      sku: 'SKU-001',
      unitPriceCentavos: 10_000,
    })
    expect(detail.totalCentavos).toBe(22_400)
  })

  it('projects a voided sale with its attribution and full name', () => {
    const { result } = sealedSale(ADMIN, 'GC-7777')
    db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run('Mia Manager', MANAGER.id)
    db.prepare(
      `UPDATE sales
          SET status = 'VOIDED', void_reason = 'Customer changed their mind',
              voided_by = ?, voided_at = ?
        WHERE id = ?`,
    ).run(MANAGER.id, '2026-12-14T10:00:00.000Z', result.saleId)

    const detail = sales.get(result.saleId, ADMIN)
    expect(detail.status).toBe('VOIDED')
    expect(detail.receipt.status).toBe('VOIDED')
    expect(detail.void).toEqual({
      reason: 'Customer changed their mind',
      byName: 'Mia Manager',
      at: '2026-12-14T10:00:00.000Z',
    })
    // Amounts survive a void unchanged.
    expect(detail.totalCentavos).toBe(22_400)
    expect(detail.receipt.totals.totalCentavos).toBe(22_400)
  })

  it('scopes a Cashier to their own sale and denies other cashiers', () => {
    const { result } = sealedSale(CASHIER)
    expect(sales.get(result.saleId, CASHIER).receiptNo).toBe(result.receiptNo)
    expect(sales.get(result.saleId, MANAGER).receiptNo).toBe(result.receiptNo)
    expect(sales.get(result.saleId, ADMIN).receiptNo).toBe(result.receiptNo)

    const otherCashier: SaleActor = {
      id: 'u-cashier-2',
      username: 'cashier2',
      fullName: 'Nina Cashier',
      role: 'CASHIER',
    }
    insertUser(otherCashier.id, 'CASHIER')

    const error = capture(() => sales.get(result.saleId, otherCashier))
    expect(error.code).toBe('FORBIDDEN')
    expect(error.message).toBe('You do not have permission to view that receipt.')
  })

  it('denies a Cashier access to their own sale from an earlier local day', () => {
    const { result } = sealedSale(CASHIER)
    try {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(Date.now() + 24 * 60 * 60 * 1000))
      const error = capture(() => sales.get(result.saleId, CASHIER))
      expect(error.code).toBe('FORBIDDEN')
    } finally {
      vi.useRealTimers()
    }

    // A manager may still read it.
    expect(sales.get(result.saleId, MANAGER).receiptNo).toBe(result.receiptNo)
  })

  it('reports NOT_FOUND for an unknown sale before checking permission', () => {
    const error = capture(() =>
      sales.get('00000000-0000-4000-8000-000000000000', CASHIER),
    )
    expect(error.code).toBe('NOT_FOUND')
    expect(error.message).toBe('Receipt not found.')
  })
})
