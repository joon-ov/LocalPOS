import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { migrate } from '../../src/main/db/migrate'
import { UNCATEGORIZED_CATEGORY_ID } from '../../src/shared/products'
import { ReportService } from '../../src/main/services/report.service'
import { ReportExportService } from '../../src/main/services/report-export.service'

function seedUser(db: DatabasePort, row: { id: string; username: string; role: string; fullName: string; active?: boolean }) {
  db.prepare(
    `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
       must_change_password, is_active, failed_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'x', 0, ?, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  ).run(row.id, row.username, row.username.toLowerCase(), row.fullName, row.role, row.active === false ? 0 : 1)
}

function seedBase(db: DatabasePort) {
  // Users (cashier/admin/manager) for cashier report join
  seedUser(db, { id: 'u-admin', username: 'admin', role: 'ADMIN', fullName: 'Ana Admin' })
  seedUser(db, { id: 'u-cashier', username: 'cashier', role: 'CASHIER', fullName: 'Cara Cashier' })
  seedUser(db, { id: 'u-manager', username: 'manager', role: 'MANAGER', fullName: 'Mia Manager' })
  // Inactive user should NOT appear as zero row.
  seedUser(db, { id: 'u-inactive', username: 'inactive', role: 'CASHIER', fullName: 'Idle User', active: false })

  // Categories
  db.prepare(
    `INSERT INTO categories (id, name, sort_order, is_active, created_at, updated_at)
     VALUES (?, ?, 0, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  ).run('c-drinks', 'Drinks')

  // Products
  const insertProduct = db.prepare(
    `INSERT INTO products (id, name, sku, category_id, cost_centavos, price_centavos, track_inventory, stock_qty, low_stock_threshold, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  )
  insertProduct.run('p-coffee', 'Coffee', 'COF-001', 'c-drinks', 5000, 10000, 10, 2)
  insertProduct.run('p-tea', 'Tea', 'TEA-001', 'c-drinks', 3000, 8000, 5, 1)
  insertProduct.run('p-mug', 'Mug', 'MUG-001', UNCATEGORIZED_CATEGORY_ID, 2000, 5000, 0, 2) // out of stock
  insertProduct.run('p-low', 'Low Item', 'LOW-001', 'c-drinks', 1000, 2000, 2, 5) // low stock
}

function insertSale(
  db: DatabasePort,
  row: {
    id: string
    receiptNo: string
    cashierId: string
    cashierName: string
    createdAt: string // ISO
    subtotal: number
    discount: number
    tax: number
    total: number
    itemCount: number
    paymentMethod: 'CASH' | 'GCASH' | 'MAYA' | 'CARD'
    status: 'COMPLETED' | 'VOIDED'
    voidedAt?: string | null
    voidedBy?: string | null
    voidReason?: string | null
  },
) {
  const isVoided = row.status === 'VOIDED'
  db.prepare(
    `INSERT INTO sales (
      id, receipt_no, cashier_id, cashier_name, subtotal_centavos, discount_type, discount_value,
      discount_centavos, tax_rate_bp, tax_inclusive, tax_centavos, total_centavos, item_count,
      payment_method, status, amount_tendered_centavos, change_centavos, payment_reference,
      created_at, voided_at, voided_by, void_reason
    ) VALUES (?, ?, ?, ?, ?, 'NONE', 0, ?, 1200, 1, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.receiptNo,
    row.cashierId,
    row.cashierName,
    row.subtotal,
    row.discount,
    row.tax,
    row.total,
    row.itemCount,
    row.paymentMethod,
    row.status,
    row.paymentMethod === 'CASH' ? row.total : null,
    row.paymentMethod === 'CASH' ? 0 : null,
    row.createdAt,
    isVoided ? (row.voidedAt ?? row.createdAt) : null,
    isVoided ? (row.voidedBy ?? 'u-admin') : null,
    isVoided ? (row.voidReason ?? 'Test void') : null,
  )
}

function insertItem(
  db: DatabasePort,
  row: {
    saleId: string
    productId: string
    name: string
    sku: string
    unit: number
    qty: number
    line: number
    position: number
  },
) {
  db.prepare(
    `INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, unit_price_centavos, quantity, line_total_centavos, position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `si-${row.saleId}-${row.position}`,
    row.saleId,
    row.productId,
    row.name,
    row.sku,
    row.unit,
    row.qty,
    row.line,
    row.position,
  )
}

describe('ReportService', () => {
  let db: DatabasePort
  let reports: ReportService

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-reports-'))
    db = openDatabase(join(dir, 'pos.db'))
    migrate(db)
    seedBase(db)
    reports = new ReportService(db)

    // Day: 2026-03-15 local. Use local Date -> ISO for created_at so localtime grouping matches.
    const d1 = new Date(2026, 2, 15, 9, 10, 0).toISOString() // 9:10 local
    const d2 = new Date(2026, 2, 15, 14, 30, 0).toISOString() // 14:30 local
    const d3 = new Date(2026, 2, 15, 16, 0, 0).toISOString() // voided same day
    const dPrev = new Date(2026, 2, 14, 11, 0, 0).toISOString() // previous day

    // Sale 1 (cashier, completed): Coffee x2 (20000) + Tea x1 (8000) = 28000 gross, tax 3000
    insertSale(db, {
      id: 's1',
      receiptNo: 'INV-20260315-0001',
      cashierId: 'u-cashier',
      cashierName: 'Cara Cashier',
      createdAt: d1,
      subtotal: 28000,
      discount: 0,
      tax: 3000,
      total: 28000,
      itemCount: 3,
      paymentMethod: 'CASH',
      status: 'COMPLETED',
    })
    insertItem(db, { saleId: 's1', productId: 'p-coffee', name: 'Coffee', sku: 'COF-001', unit: 10000, qty: 2, line: 20000, position: 0 })
    insertItem(db, { saleId: 's1', productId: 'p-tea', name: 'Tea', sku: 'TEA-001', unit: 8000, qty: 1, line: 8000, position: 1 })

    // Sale 2 (admin, completed): Mug x1 (5000) gross, tax 536
    insertSale(db, {
      id: 's2',
      receiptNo: 'INV-20260315-0002',
      cashierId: 'u-admin',
      cashierName: 'Ana Admin',
      createdAt: d2,
      subtotal: 5000,
      discount: 0,
      tax: 536,
      total: 5000,
      itemCount: 1,
      paymentMethod: 'GCASH',
      status: 'COMPLETED',
    })
    insertItem(db, { saleId: 's2', productId: 'p-mug', name: 'Mug', sku: 'MUG-001', unit: 5000, qty: 1, line: 5000, position: 0 })

    // Sale 3 (cashier, VOIDED): should be excluded from revenue aggregates
    insertSale(db, {
      id: 's3',
      receiptNo: 'INV-20260315-0003',
      cashierId: 'u-cashier',
      cashierName: 'Cara Cashier',
      createdAt: d3,
      subtotal: 10000,
      discount: 0,
      tax: 1071,
      total: 10000,
      itemCount: 1,
      paymentMethod: 'CASH',
      status: 'VOIDED',
      voidedAt: new Date(2026, 2, 15, 16, 5, 0).toISOString(),
    })
    insertItem(db, { saleId: 's3', productId: 'p-coffee', name: 'Coffee', sku: 'COF-001', unit: 10000, qty: 1, line: 10000, position: 0 })

    // Sale 4 (previous day, completed): should be excluded by range
    insertSale(db, {
      id: 's4',
      receiptNo: 'INV-20260314-0001',
      cashierId: 'u-cashier',
      cashierName: 'Cara Cashier',
      createdAt: dPrev,
      subtotal: 7000,
      discount: 0,
      tax: 750,
      total: 7000,
      itemCount: 1,
      paymentMethod: 'CASH',
      status: 'COMPLETED',
    })
    insertItem(db, { saleId: 's4', productId: 'p-tea', name: 'Tea', sku: 'TEA-001', unit: 7000, qty: 1, line: 7000, position: 0 })
  })

  afterEach(() => {
    db.close()
  })

  const dayRange = { preset: 'CUSTOM' as const, from: '2026-03-15', to: '2026-03-15' }

  it('computes summary with voids excluded from revenue but counted', () => {
    const r = reports.summary(dayRange)
    expect(r.range.fromDay).toBe('2026-03-15')
    expect(r.grossCentavos).toBe(33000) // s1 + s2
    expect(r.taxCentavos).toBe(3536)
    expect(r.netCentavos).toBe(33000 - 3536)
    expect(r.transactions).toBe(2)
    expect(r.itemsSold).toBe(4)
    expect(r.averageCentavos).toBe(16500)
    expect(r.voidCount).toBe(1)
    expect(r.voidValueCentavos).toBe(10000)
  })

  it('computes payment breakdown with stable method ordering and zero methods', () => {
    const r = reports.payments(dayRange)
    expect(r.rows.map((row) => row.method)).toEqual(['CASH', 'GCASH', 'MAYA', 'CARD'])
    const cash = r.rows.find((row) => row.method === 'CASH')!
    const gcash = r.rows.find((row) => row.method === 'GCASH')!
    expect(cash.count).toBe(1)
    expect(cash.totalCentavos).toBe(28000)
    expect(gcash.count).toBe(1)
    expect(gcash.totalCentavos).toBe(5000)
    const maya = r.rows.find((row) => row.method === 'MAYA')!
    expect(maya.count).toBe(0)
    expect(maya.totalCentavos).toBe(0)
    expect(maya.shareBp).toBe(0)
    // shares sum to ~10000 bp
    const totalBp = r.rows.reduce((s, row) => s + row.shareBp, 0)
    expect(totalBp).toBeGreaterThanOrEqual(9999)
    expect(totalBp).toBeLessThanOrEqual(10001)
  })

  it('computes top products by quantity then revenue then name', () => {
    const r = reports.topProducts({ ...dayRange, limit: 10 })
    // qty desc, revenue desc, name asc: Coffee(2,20000), Tea(1,8000), Mug(1,5000)
    expect(r.rows.map((row) => row.name)).toEqual(['Coffee', 'Tea', 'Mug'])
    expect(r.rows[0]).toMatchObject({ productId: 'p-coffee', quantity: 2, revenueCentavos: 20000 })
    expect(r.rows[1]).toMatchObject({ productId: 'p-tea', quantity: 1, revenueCentavos: 8000 })
    expect(r.rows[2]).toMatchObject({ productId: 'p-mug', quantity: 1, revenueCentavos: 5000 })
  })

  it('computes category breakdown and groups uncategorized', () => {
    const r = reports.categories(dayRange)
    // Drinks = coffee 20000 + tea 8000 = 28000; Uncategorized = mug 5000
    expect(r.rows[0]).toMatchObject({ name: 'Drinks', revenueCentavos: 28000 })
    expect(r.rows[1]).toMatchObject({ name: 'Uncategorized', revenueCentavos: 5000 })
  })

  it('computes hourly timeseries for a single day with zero-fill', () => {
    const r = reports.timeseries({ ...dayRange })
    expect(r.range.bucket).toBe('hour')
    expect(r.rows).toHaveLength(24)
    const nine = r.rows.find((row) => row.label === '9:00 AM')
    const twoPm = r.rows.find((row) => row.label === '2:00 PM')
    expect(nine?.totalCentavos).toBe(28000)
    expect(nine?.transactions).toBe(1)
    expect(twoPm?.totalCentavos).toBe(5000)
    expect(twoPm?.transactions).toBe(1)
    // some empty hour
    const threeAm = r.rows.find((row) => row.label.startsWith('3:'))
    expect(threeAm?.totalCentavos).toBe(0)
  })

  it('computes daily timeseries for multi-day range with zero-fill', () => {
    const r = reports.timeseries({ preset: 'CUSTOM', from: '2026-03-14', to: '2026-03-15' })
    expect(r.range.bucket).toBe('day')
    expect(r.rows).toHaveLength(2)
    expect(r.rows[0]?.totalCentavos).toBe(7000) // 14th
    expect(r.rows[1]?.totalCentavos).toBe(33000) // 15th
  })

  it('computes cashier report including active zero-sales users and excluding inactive', () => {
    const r = reports.cashiers(dayRange)
    const names = r.rows.map((row) => row.name)
    expect(names).toContain('Cara Cashier')
    expect(names).toContain('Ana Admin')
    expect(names).toContain('Mia Manager') // active, zero sales
    expect(names).not.toContain('Idle User') // inactive

    const cara = r.rows.find((row) => row.userId === 'u-cashier')!
    expect(cara.count).toBe(1) // void excluded from count/gross
    expect(cara.grossCentavos).toBe(28000)
    expect(cara.itemsSold).toBe(3)
    expect(cara.voidCount).toBe(1)
    expect(cara.averageCentavos).toBe(28000)

    const mia = r.rows.find((row) => row.userId === 'u-manager')!
    expect(mia.count).toBe(0)
    expect(mia.grossCentavos).toBe(0)
    expect(mia.averageCentavos).toBe(0)
  })

  it('computes inventory snapshot from tracked active products', () => {
    const r = reports.inventory()
    // tracked active: coffee(5000*10=50000)+tea(3000*5=15000)+mug(2000*0=0)+low(1000*2=2000)=67000
    expect(r.stockValueCentavos).toBe(67000)
    expect(r.unitsOnHand).toBe(17)
    // mug qty 0 => out of stock; low item qty 2 <= 5 => low stock
    expect(r.outOfStock).toBe(1)
    expect(r.lowStock).toBe(1)
  })

  it('returns empty/zero-safe results for an empty range', () => {
    const empty = { preset: 'CUSTOM' as const, from: '2026-01-01', to: '2026-01-01' }
    const summary = reports.summary(empty)
    expect(summary.grossCentavos).toBe(0)
    expect(summary.transactions).toBe(0)
    expect(summary.averageCentavos).toBe(0)
    expect(summary.voidCount).toBe(0)

    const payments = reports.payments(empty)
    expect(payments.rows).toHaveLength(4)
    expect(payments.rows.every((r) => r.count === 0 && r.totalCentavos === 0)).toBe(true)

    const products = reports.topProducts({ ...empty, limit: 10 })
    expect(products.rows).toEqual([])
  })

  it('dashboard scopes to cashier (self) and hides store counts', () => {
    const d = reports.dashboard({ id: 'u-cashier', role: 'CASHIER' })
    expect(d.scope).toBe('SELF')
    expect(d.counts).toBeUndefined()
    expect(d.lowStock).toBeUndefined()
    // dashboard uses TODAY (local clock); seeded data may not be "today", so assert shape/scope only.
    expect(d.kpis).toBeDefined()
    expect(Array.isArray(d.recent)).toBe(true)
  })

  it('dashboard store scope includes counts and low stock list', () => {
    const d = reports.dashboard({ id: 'u-admin', role: 'ADMIN' })
    expect(d.scope).toBe('STORE')
    expect(d.counts).toEqual({ lowStock: 1, outOfStock: 1 })
    expect(d.lowStock?.map((r) => r.name)).toContain('Mug')
    expect(d.lowStock?.map((r) => r.name)).toContain('Low Item')
  })
})

describe('ReportExportService', () => {
  it('exports a CSV file and allows showInFolder only for exported paths', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-report-export-'))
    const db = openDatabase(join(dir, 'pos.db'))
    migrate(db)
    // minimal seed
    db.prepare(
      `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
         must_change_password, is_active, failed_attempts, created_at, updated_at)
       VALUES ('u-admin','admin','admin','Ana Admin','ADMIN','x',0,1,0,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')`,
    ).run()
    const reports = new ReportService(db)
    const target = join(dir, 'out.csv')
    const service = new ReportExportService({
      reports,
      chooseSavePath: async () => target,
      showItemInFolder: () => {},
      logger: { info: () => {}, warn: () => {}, error: () => {} } as never,
    })

    const result = await service.export({ preset: 'TODAY', block: 'summary', topLimit: 10 })
    expect(result.cancelled).toBe(false)
    if (result.cancelled) throw new Error('expected export')
    expect(result.path).toBe(target)
    const content = await import('node:fs/promises').then((m) => m.readFile(target, 'utf8'))
    expect(content).toContain('Metric,Value')
    expect(content).toContain('Gross sales')

    expect(() => service.showInFolder(target)).not.toThrow()
    expect(() => service.showInFolder(join(dir, 'nope.csv'))).toThrow()

    db.close()
  })
})
