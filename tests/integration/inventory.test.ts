import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { migrate } from '../../src/main/db/migrate'
import { AppError } from '../../src/shared/errors'
import { UNCATEGORIZED_CATEGORY_ID } from '../../src/shared/products'
import type {
  AdjustStockResult,
  InventoryListResult,
  InventoryMovementPage,
  InventoryReconcileResult,
  Result,
} from '../../src/shared/types'
import type { Actor } from '../../src/main/services/actor'
import { AuditService } from '../../src/main/services/audit.service'
import { AuthService } from '../../src/main/services/auth.service'
import { CategoryService } from '../../src/main/services/category.service'
import { ProductGroupService } from '../../src/main/services/group.service'
import { ImageService } from '../../src/main/services/image.service'
import type { ImageTranscoder } from '../../src/main/services/image.service'
import { InventoryService } from '../../src/main/services/inventory.service'
import { ProductService } from '../../src/main/services/product.service'
import { ReceiptExportService } from '../../src/main/services/receipt.service'
import { SaleService } from '../../src/main/services/sale.service'
import { SessionService } from '../../src/main/services/session.service'
import { SettingsService } from '../../src/main/services/settings.service'
import type { IpcContext } from '../../src/main/ipc/context'
import { registerIpc } from '../../src/main/ipc'
import type { Logger } from '../../src/main/logger'

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, input: unknown) => Promise<unknown>>(),
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, input: unknown) => Promise<unknown>): void => {
      handlers.set(channel, handler)
    },
  },
}))

const TRUSTED_URL = 'file:///app/out/renderer/index.html'
const ACTOR: Actor = { id: 'u-admin', username: 'admin' }
const MANAGER: Actor = { id: 'u-manager', username: 'manager' }
const unusedTranscoder: ImageTranscoder = {
  transcode: () => Promise.reject(new Error('not used')),
}
const logger: Logger = { info: () => {}, warn: () => {}, error: () => {} }

let db: DatabasePort
let settings: SettingsService
let audit: AuditService
let sessions: SessionService
let categories: CategoryService
let products: ProductService
let inventory: InventoryService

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
  sku?: string
  costCentavos?: number
  initialStock?: number
  lowStockThreshold?: number
  trackInventory?: boolean
  isActive?: boolean
}

function createProduct(options: ProductOptions = {}) {
  return products.create(
    {
      name: options.name ?? 'Iced Latte',
      sku: options.sku ?? 'COF-001',
      categoryId: UNCATEGORIZED_CATEGORY_ID,
      priceCentavos: 12000,
      costCentavos: options.costCentavos ?? 4500,
      initialStock: options.initialStock ?? 0,
      lowStockThreshold: options.lowStockThreshold ?? 5,
      trackInventory: options.trackInventory ?? true,
      isActive: options.isActive ?? true,
    },
    ACTOR,
  )
}

function localDay(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 86_400_000)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`
}

function movementCount(productId: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS total FROM inventory_movements WHERE product_id = ?')
    .get<{ total: number }>(productId)
  return Number(row?.total ?? 0)
}

function stockQty(productId: string): number {
  const row = db
    .prepare('SELECT stock_qty FROM products WHERE id = ?')
    .get<{ stock_qty: number }>(productId)
  return Number(row?.stock_qty ?? 0)
}

async function invoke<T>(channel: string, input?: unknown): Promise<Result<T>> {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`Channel not registered: ${channel}`)
  return (await handler({ senderFrame: { url: TRUSTED_URL } }, input)) as Result<T>
}

beforeEach(() => {
  handlers.clear()
  db = openDatabase(':memory:')
  migrate(db)
  settings = new SettingsService(db)
  audit = new AuditService(db)
  sessions = new SessionService(settings)
  const images = new ImageService(mkdtempSync(join(tmpdir(), 'pos-inventory-')), unusedTranscoder)
  categories = new CategoryService(db, audit)
  products = new ProductService(db, settings, audit, images)
  const groups = new ProductGroupService(db, settings, audit, images, products)
  inventory = new InventoryService(db, audit)
  insertUser(ACTOR.id, 'ADMIN')
  insertUser(MANAGER.id, 'MANAGER')
  insertUser('u-cashier', 'CASHIER')

  const sales = new SaleService(db, settings, audit)
  const context: IpcContext = {
    db,
    settings,
    sessions,
    auth: new AuthService(db, settings, audit, sessions),
    audit,
    categories,
    products,
    groups,
    images,
    inventory,
    sales,
    salesExport: {
      export: async () => ({ cancelled: true as const }),
      showInFolder: () => ({ ok: true as const }),
    } as never,
    reports: {} as never,
    reportExport: {
      export: async () => ({ cancelled: true as const }),
      showInFolder: () => ({ ok: true as const }),
    } as never,
    receipts: new ReceiptExportService({
      sales,
      renderer: { render: async () => {} },
      chooseSavePath: async () => null,
      showItemInFolder: () => {},
      logger,
    }),
    users: {} as never,
    backup: {} as never,
    updates: {} as never,
    logger,
    trustedOrigins: ['file:///app/out/renderer/'],
    appVersion: '0.0.0-test',
    dbPath: ':memory:',
    isPackaged: true,
    platform: 'darwin',
    userDataPath: '',
    logPath: '',
    pickLogo: async () => ({ cancelled: true as const }),
    pickBackupDestination: async () => null,
    pickRestoreFolder: async () => null,
  }
  registerIpc(context)
})

afterEach(() => {
  sessions.stopIdleTimer()
  db.close()
})

describe('stock levels', () => {
  it('lists active tracked products with value and last movement, sorted by name', () => {
    const out = createProduct({ name: 'Zebra Cake', sku: 'SNK-001', costCentavos: 500, initialStock: 0 })
    const low = createProduct({ name: 'Mocha', sku: 'COF-002', costCentavos: 3000, initialStock: 3 })
    const healthy = createProduct({ name: 'Iced Latte', sku: 'COF-001', costCentavos: 4500, initialStock: 10 })

    const result = inventory.list({})
    expect(result.rows.map((row) => row.productId)).toEqual([healthy.id, low.id, out.id])
    expect(result.rows[0]).toMatchObject({
      name: 'Iced Latte',
      sku: 'COF-001',
      categoryName: 'Uncategorized',
      stockQty: 10,
      lowStockThreshold: 5,
      stockState: 'IN_STOCK',
      costCentavos: 4500,
      stockValueCentavos: 45_000,
    })
    expect(result.rows[0]?.lastMovementAt).toBeTruthy()
    expect(result.rows[1]).toMatchObject({ stockState: 'LOW', stockValueCentavos: 9000 })
    expect(result.rows[2]).toMatchObject({ stockState: 'OUT', stockValueCentavos: 0 })
    expect(result.summary).toEqual({
      totalStockValueCentavos: 54_000,
      lowStockCount: 1,
      outOfStockCount: 1,
    })
  })

  it('excludes untracked and archived products from rows, summary and stock value', () => {
    const tracked = createProduct({ name: 'Tracked', sku: 'TRK-001', costCentavos: 1000, initialStock: 4 })
    createProduct({
      name: 'Untracked',
      sku: 'UNT-001',
      costCentavos: 9999,
      initialStock: 50,
      trackInventory: false,
    })
    const archived = createProduct({
      name: 'Archived',
      sku: 'ARC-001',
      costCentavos: 2000,
      initialStock: 7,
    })
    products.setActive({ id: archived.id, active: false }, ACTOR)

    const result = inventory.list({})
    expect(result.rows.map((row) => row.productId)).toEqual([tracked.id])
    expect(result.rows.some((row) => row.name === 'Untracked')).toBe(false)
    expect(result.summary.totalStockValueCentavos).toBe(4000)
  })

  it('filters by search, category, low and out without changing the global summary', () => {
    const category = categories.create({ name: 'Coffee' }, ACTOR)
    const latte = products.create(
      {
        name: 'Iced Latte',
        sku: 'COF-001',
        categoryId: category.id,
        priceCentavos: 12000,
        costCentavos: 4500,
        initialStock: 10,
        lowStockThreshold: 5,
        trackInventory: true,
        isActive: true,
      },
      ACTOR,
    )
    const mocha = createProduct({ name: 'Mocha', sku: 'COF-002', initialStock: 3 })
    const cake = createProduct({ name: 'Cake', sku: 'SNK-001', initialStock: 0 })

    expect(inventory.list({ query: 'latte' }).rows.map((row) => row.productId)).toEqual([latte.id])
    expect(inventory.list({ query: 'cof-002' }).rows.map((row) => row.productId)).toEqual([
      mocha.id,
    ])
    expect(inventory.list({ categoryId: category.id }).rows.map((row) => row.productId)).toEqual([
      latte.id,
    ])
    expect(inventory.list({ lowStockOnly: true }).rows.map((row) => row.productId)).toEqual([
      mocha.id,
    ])
    expect(inventory.list({ outOfStockOnly: true }).rows.map((row) => row.productId)).toEqual([
      cake.id,
    ])

    const filtered = inventory.list({ query: 'latte' })
    expect(filtered.rows).toHaveLength(1)
    expect(filtered.summary).toEqual({
      totalStockValueCentavos: 10 * 4500 + 3 * 4500,
      lowStockCount: 1,
      outOfStockCount: 1,
    })
  })
})

describe('manual adjustments', () => {
  it('adds stock with one movement, the new balance and an audit row', () => {
    const product = createProduct({ initialStock: 6 })
    const result = inventory.adjust(
      { productId: product.id, type: 'ADJUSTMENT_IN', quantity: 24, reason: 'Delivery, DR 1042' },
      ACTOR,
    )

    expect(result.stockQty).toBe(30)
    expect(result.stockState).toBe('IN_STOCK')
    expect(result.movement).toMatchObject({
      productId: product.id,
      productName: 'Iced Latte',
      type: 'ADJUSTMENT_IN',
      quantityDelta: 24,
      stockBefore: 6,
      stockAfter: 30,
      reason: 'Delivery, DR 1042',
      userName: 'u-admin',
      referenceType: 'MANUAL',
    })
    expect(stockQty(product.id)).toBe(30)
    expect(movementCount(product.id)).toBe(2)

    const auditRow = db
      .prepare("SELECT action, details FROM audit_log WHERE action = 'STOCK_ADJUSTED'")
      .get<{ action: string; details: string }>()
    expect(auditRow?.details).toContain('Delivery, DR 1042')
    expect(auditRow?.details).toContain('"stockBefore":6')
    expect(auditRow?.details).toContain('"stockAfter":30')
  })

  it('removes stock, reaching LOW and OUT at the expected boundaries', () => {
    const product = createProduct({ initialStock: 30 })
    const toLow = inventory.adjust(
      { productId: product.id, type: 'ADJUSTMENT_OUT', quantity: 27, reason: 'Damaged cups' },
      ACTOR,
    )
    expect(toLow.stockQty).toBe(3)
    expect(toLow.stockState).toBe('LOW')

    const toOut = inventory.adjust(
      { productId: product.id, type: 'ADJUSTMENT_OUT', quantity: 3, reason: 'Sold at counter' },
      ACTOR,
    )
    expect(toOut.stockQty).toBe(0)
    expect(toOut.stockState).toBe('OUT')
  })

  it('refuses a removal larger than the stock on hand and writes nothing', () => {
    const product = createProduct({ initialStock: 6 })
    const error = capture(() =>
      inventory.adjust(
        { productId: product.id, type: 'ADJUSTMENT_OUT', quantity: 7, reason: 'Too many' },
        ACTOR,
      ),
    )
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fields?.quantity).toBe('Only 6 on hand. Enter 6 or fewer.')
    expect(stockQty(product.id)).toBe(6)
    expect(movementCount(product.id)).toBe(1)
  })

  it('sets an absolute count and records the exact difference, including zero', () => {
    const product = createProduct({ initialStock: 22 })

    const corrected = inventory.adjust(
      { productId: product.id, type: 'CORRECTION', quantity: 18, reason: 'Month-end count' },
      ACTOR,
    )
    expect(corrected.stockQty).toBe(18)
    expect(corrected.movement.quantityDelta).toBe(-4)
    expect(corrected.movement.stockBefore).toBe(22)
    expect(corrected.movement.stockAfter).toBe(18)

    const unchanged = inventory.adjust(
      { productId: product.id, type: 'CORRECTION', quantity: 18, reason: 'Recount' },
      ACTOR,
    )
    expect(unchanged.stockQty).toBe(18)
    expect(unchanged.movement.quantityDelta).toBe(0)
    expect(unchanged.movement.stockBefore).toBe(18)
    expect(unchanged.movement.stockAfter).toBe(18)
    expect(movementCount(product.id)).toBe(3)
  })

  it('refuses untracked products and unknown products', () => {
    const untracked = createProduct({ name: 'Sticker', sku: 'STK-001', trackInventory: false })
    const untrackedError = capture(() =>
      inventory.adjust(
        { productId: untracked.id, type: 'ADJUSTMENT_IN', quantity: 1, reason: 'Receive' },
        ACTOR,
      ),
    )
    expect(untrackedError.code).toBe('CONFLICT')
    expect(untrackedError.message).toBe('This product does not track inventory.')

    const missing = capture(() =>
      inventory.adjust(
        {
          productId: '99999999-9999-4999-8999-999999999999',
          type: 'ADJUSTMENT_IN',
          quantity: 1,
          reason: 'Receive',
        },
        ACTOR,
      ),
    )
    expect(missing.code).toBe('NOT_FOUND')
  })

  it('rejects a stale expectedStock token without writing', () => {
    const product = createProduct({ initialStock: 10 })
    const error = capture(() =>
      inventory.adjust(
        {
          productId: product.id,
          type: 'ADJUSTMENT_IN',
          quantity: 1,
          reason: 'Receive',
          expectedStock: 9,
        },
        ACTOR,
      ),
    )
    expect(error.code).toBe('CONFLICT')
    expect(error.message).toBe('Stock changed while you were editing. Review the new quantity.')
    expect(stockQty(product.id)).toBe(10)
    expect(movementCount(product.id)).toBe(1)

    const refreshed = inventory.adjust(
      {
        productId: product.id,
        type: 'ADJUSTMENT_IN',
        quantity: 1,
        reason: 'Receive',
        expectedStock: 10,
      },
      ACTOR,
    )
    expect(refreshed.stockQty).toBe(11)
  })

  it('allows adjusting an archived product for cleanup', () => {
    const product = createProduct({ initialStock: 5 })
    products.setActive({ id: product.id, active: false }, ACTOR)

    const result = inventory.adjust(
      { productId: product.id, type: 'ADJUSTMENT_OUT', quantity: 5, reason: 'Disposed at close' },
      ACTOR,
    )
    expect(result.stockQty).toBe(0)
    expect(result.stockState).toBe('OUT')
  })

  it('validates the reason in the service as well as the schema', () => {
    const product = createProduct()
    const error = capture(() =>
      inventory.adjust(
        { productId: product.id, type: 'ADJUSTMENT_IN', quantity: 1, reason: '  ab  ' },
        ACTOR,
      ),
    )
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fields?.reason).toMatch(/at least 3/)
    expect(movementCount(product.id)).toBe(0)
  })
})

describe('movement history', () => {
  it('filters by product, type and local date range, newest first', () => {
    const latte = createProduct({ name: 'Iced Latte', sku: 'COF-001' })
    const cake = createProduct({ name: 'Cake', sku: 'SNK-001' })

    inventory.adjust(
      { productId: latte.id, type: 'ADJUSTMENT_IN', quantity: 10, reason: 'Delivery' },
      ACTOR,
    )
    inventory.adjust(
      { productId: latte.id, type: 'ADJUSTMENT_OUT', quantity: 2, reason: 'Damaged' },
      ACTOR,
    )
    inventory.adjust(
      { productId: cake.id, type: 'ADJUSTMENT_IN', quantity: 5, reason: 'Delivery' },
      ACTOR,
    )

    const all = inventory.movements({ limit: 50, offset: 0 })
    expect(all.total).toBe(3)
    expect(all.rows[0]?.productId).toBe(cake.id)
    expect(all.rows.map((row) => row.type)).toContain('ADJUSTMENT_OUT')

    const forLatte = inventory.movements({ productId: latte.id, limit: 50, offset: 0 })
    expect(forLatte.total).toBe(2)
    expect(forLatte.rows.map((row) => row.quantityDelta)).toEqual([-2, 10])

    const onlyIn = inventory.movements({ type: 'ADJUSTMENT_IN', limit: 50, offset: 0 })
    expect(onlyIn.total).toBe(2)

    const today = localDay()
    expect(inventory.movements({ from: today, limit: 50, offset: 0 }).total).toBe(3)
    expect(inventory.movements({ to: today, limit: 50, offset: 0 }).total).toBe(3)
    expect(inventory.movements({ from: localDay(1), limit: 50, offset: 0 }).total).toBe(0)
    expect(inventory.movements({ to: localDay(-1), limit: 50, offset: 0 }).total).toBe(0)
  })

  it('paginates at 50 rows and reports the total', () => {
    const product = createProduct()
    for (let index = 0; index < 60; index += 1) {
      inventory.adjust(
        { productId: product.id, type: 'ADJUSTMENT_IN', quantity: 1, reason: `Batch ${index}` },
        ACTOR,
      )
    }

    const first = inventory.movements({ limit: 50, offset: 0 })
    expect(first.total).toBe(60)
    expect(first.rows).toHaveLength(50)
    const second = inventory.movements({ limit: 50, offset: 50 })
    expect(second.total).toBe(60)
    expect(second.rows).toHaveLength(10)
    expect(new Set([...first.rows, ...second.rows].map((row) => row.id)).size).toBe(60)
  })
})

describe('ledger integrity', () => {
  it('keeps stock_qty equal to the ledger sum after 100 mixed operations', () => {
    const product = createProduct({ initialStock: 10 })
    let expected = 10

    for (let index = 0; index < 100; index += 1) {
      const step = index % 4
      if (step === 0) {
        inventory.adjust(
          { productId: product.id, type: 'ADJUSTMENT_IN', quantity: 3, reason: 'Restock' },
          ACTOR,
        )
        expected += 3
      } else if (step === 1) {
        inventory.adjust(
          { productId: product.id, type: 'ADJUSTMENT_OUT', quantity: 1, reason: 'Damage' },
          ACTOR,
        )
        expected -= 1
      } else if (step === 2) {
        inventory.adjust(
          { productId: product.id, type: 'CORRECTION', quantity: expected, reason: 'Recount' },
          ACTOR,
        )
      } else {
        inventory.adjust(
          { productId: product.id, type: 'ADJUSTMENT_OUT', quantity: 2, reason: 'Damage' },
          ACTOR,
        )
        expected -= 2
      }
    }

    expect(expected).toBe(10)
    const ledger = db
      .prepare('SELECT SUM(quantity_delta) AS total FROM inventory_movements WHERE product_id = ?')
      .get<{ total: number }>(product.id)
    expect(Number(ledger?.total)).toBe(expected)
    expect(stockQty(product.id)).toBe(expected)
    expect(inventory.reconcile()).toEqual({ checked: 1, mismatches: [] })
  })

  it('detects a deliberately corrupted balance and reports every mismatch', () => {
    const healthy = createProduct({ name: 'Healthy', sku: 'HLT-001', initialStock: 4 })
    const corrupted = createProduct({ name: 'Corrupted', sku: 'CRP-001', initialStock: 6 })

    expect(inventory.reconcile()).toEqual({ checked: 2, mismatches: [] })

    db.prepare('UPDATE products SET stock_qty = stock_qty + 3 WHERE id = ?').run(corrupted.id)

    const result = inventory.reconcile()
    expect(result.checked).toBe(2)
    expect(result.mismatches).toEqual([
      { productId: corrupted.id, name: 'Corrupted', stockQty: 9, ledgerSum: 6 },
    ])
    expect(result.mismatches.some((mismatch) => mismatch.productId === healthy.id)).toBe(false)
  })
})

describe('inventory IPC permissions', () => {
  it('lets managers view and adjust but keeps reconcile Admin-only', async () => {
    const product = createProduct({ initialStock: 5 })
    sessions.start({
      id: MANAGER.id,
      username: MANAGER.username,
      fullName: 'Mia Manager',
      role: 'MANAGER',
      mustChangePassword: false,
    })

    const list = await invoke<InventoryListResult>('inventory.list', {})
    expect(list.ok).toBe(true)
    if (list.ok) expect(list.data.rows.map((row) => row.productId)).toEqual([product.id])

    const adjusted = await invoke<AdjustStockResult>('inventory.adjust', {
      productId: product.id,
      type: 'ADJUSTMENT_IN',
      quantity: 5,
      reason: 'Delivery',
    })
    expect(adjusted.ok).toBe(true)
    if (adjusted.ok) expect(adjusted.data.stockQty).toBe(10)

    const movements = await invoke<InventoryMovementPage>('inventory.movements', {})
    expect(movements.ok).toBe(true)

    const denied = await invoke<InventoryReconcileResult>('inventory.reconcile')
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN')
  })

  it('blocks cashiers from every inventory channel', async () => {
    createProduct({ initialStock: 5 })
    sessions.start({
      id: 'u-cashier',
      username: 'cashier',
      fullName: 'Cara Cashier',
      role: 'CASHIER',
      mustChangePassword: false,
    })

    for (const channel of ['inventory.list', 'inventory.movements', 'inventory.adjust']) {
      const result = await invoke(channel, {})
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('FORBIDDEN')
    }
    const reconcile = await invoke('inventory.reconcile')
    expect(reconcile.ok).toBe(false)
    if (!reconcile.ok) expect(reconcile.error.code).toBe('FORBIDDEN')
  })

  it('lets an Admin reconcile and returns zero mismatches', async () => {
    createProduct({ initialStock: 5 })
    sessions.start({
      id: ACTOR.id,
      username: ACTOR.username,
      fullName: 'Ana Admin',
      role: 'ADMIN',
      mustChangePassword: false,
    })

    const result = await invoke<InventoryReconcileResult>('inventory.reconcile')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data).toEqual({ checked: 1, mismatches: [] })
  })

  it('rejects an invalid adjustment through the IPC schema before the service runs', async () => {
    const product = createProduct({ initialStock: 5 })
    sessions.start({
      id: ACTOR.id,
      username: ACTOR.username,
      fullName: 'Ana Admin',
      role: 'ADMIN',
      mustChangePassword: false,
    })

    const badReason = await invoke('inventory.adjust', {
      productId: product.id,
      type: 'ADJUSTMENT_IN',
      quantity: 1,
      reason: 'no',
    })
    expect(badReason.ok).toBe(false)
    if (!badReason.ok) {
      expect(badReason.error.code).toBe('VALIDATION_ERROR')
      expect(badReason.error.fields?.reason).toMatch(/at least 3/)
    }

    const badDay = await invoke('inventory.movements', { from: '2026-02-31' })
    expect(badDay.ok).toBe(false)
    if (!badDay.ok) expect(badDay.error.code).toBe('VALIDATION_ERROR')

    expect(stockQty(product.id)).toBe(5)
  })
})
