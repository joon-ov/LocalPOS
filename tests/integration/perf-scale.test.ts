import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { migrate } from '../../src/main/db/migrate'
import { ReportService } from '../../src/main/services/report.service'

function seedUser(db: DatabasePort, id: string, username: string, fullName: string) {
  db.prepare(
    `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
       must_change_password, is_active, failed_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'CASHIER', 'x', 0, 1, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  ).run(id, username, username.toLowerCase(), fullName)
}

describe('perf/scale (synthetic 100k sales)', () => {
  let db: DatabasePort
  let cleanup: () => void
  let reports: ReportService

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-perf-'))
    db = openDatabase(join(dir, 'pos.sqlite'))
    cleanup = () => db.close()
    migrate(db)
    reports = new ReportService(db)

    seedUser(db, 'u1', 'cashier1', 'Cashier One')
    seedUser(db, 'u2', 'cashier2', 'Cashier Two')
    db.prepare(
      `INSERT INTO categories (id, name, sort_order, is_active, created_at, updated_at)
       VALUES ('c1','Drinks',0,1,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')`,
    ).run()
    db.prepare(
      `INSERT INTO products (id, name, sku, category_id, cost_centavos, price_centavos, track_inventory, stock_qty, low_stock_threshold, is_active, created_at, updated_at)
       VALUES ('p1','Coffee','COF-1','c1',5000,10000,1,999999,2,1,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')`,
    ).run()

    db.exec('BEGIN')
    try {
      db.exec(`
        WITH RECURSIVE seq(i) AS (
          SELECT 0
          UNION ALL
          SELECT i + 1 FROM seq WHERE i < 99999
        )
        INSERT INTO sales (
          id, receipt_no, cashier_id, cashier_name, subtotal_centavos, discount_type, discount_value,
          discount_centavos, tax_rate_bp, tax_inclusive, tax_centavos, total_centavos, item_count,
          payment_method, status, amount_tendered_centavos, change_centavos, payment_reference, notes,
          voided_by, void_reason, voided_at, created_at
        )
        SELECT
          's-' || i,
          'R-' || i,
          CASE WHEN i % 2 = 0 THEN 'u1' ELSE 'u2' END,
          CASE WHEN i % 2 = 0 THEN 'Cashier One' ELSE 'Cashier Two' END,
          10000, 'NONE', 0,
          0, 0, 0, 0, 10000, 1,
          'CASH', 'COMPLETED', 10000, 0, NULL, NULL,
          NULL, NULL, NULL,
          printf('2026-01-%02dT%02d:%02d:00.000Z', 1 + (i % 28), i % 24, i % 60)
        FROM seq
      `)
      db.exec(`
        WITH RECURSIVE seq(i) AS (
          SELECT 0
          UNION ALL
          SELECT i + 1 FROM seq WHERE i < 99999
        )
        INSERT INTO sale_items (
          id, sale_id, product_id, product_name, sku,
          unit_price_centavos, quantity, line_total_centavos, position
        )
        SELECT 'si-' || i, 's-' || i, 'p1', 'Coffee', 'COF-1',
               10000, 1, 10000, 0
        FROM seq
      `)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  })

  afterEach(() => {
    cleanup()
  })

  it('runs core report queries over 100k sales within a generous bound', () => {
    // Sanity: data was inserted
    const count = (db.prepare(`SELECT COUNT(*) as n FROM sales`).get() as { n: number }).n
    expect(count).toBe(100_000)

    // Use a wide range that safely covers the seeded UTC timestamps in any local timezone.
    const range = { preset: 'CUSTOM', from: '2025-12-31', to: '2026-01-31' } as const
    const start = Date.now()

    const summary = reports.summary(range)
    const payments = reports.payments(range)
    const top = reports.topProducts({ ...range, limit: 10 })
    const categories = reports.categories(range)
    const series = reports.timeseries({ ...range })
    const cashiers = reports.cashiers(range)
    const inventory = reports.inventory()

    const elapsedMs = Date.now() - start

    expect(summary.transactions).toBe(100_000)
    expect(summary.grossCentavos).toBe(1_000_000_000)
    expect(payments.rows.find((r) => r.method === 'CASH')?.count).toBe(100_000)
    expect(top.rows[0]?.name).toBe('Coffee')
    expect(categories.rows.length).toBeGreaterThan(0)
    expect(series.rows.length).toBe(series.range.dayCount)
    expect(cashiers.rows).toHaveLength(2)
    expect(inventory.unitsOnHand).toBe(999_999)

    // Generous bound for dev/CI machines; NFR-04 target is 500ms for 20k/30-day on reference HW.
    expect(elapsedMs).toBeLessThan(10000)
  })
})
