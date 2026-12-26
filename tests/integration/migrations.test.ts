import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { getSchemaVersion, LATEST_SCHEMA_VERSION, migrate } from '../../src/main/db/migrate'

const NOW = '2026-12-09T03:15:42.113Z'
const UNCATEGORIZED_ID = '00000000-0000-0000-0000-000000000001'

let db: DatabasePort

beforeEach(() => {
  db = openDatabase(':memory:')
  migrate(db)
})

afterEach(() => {
  db.close()
})

function insertUser(): void {
  db.prepare(
    `INSERT INTO users (id, username, username_norm, full_name, role, password_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('user-1', 'admin', 'admin', 'Admin User', 'ADMIN', 'scrypt$test', NOW, NOW)
}

function insertProduct(): void {
  db.prepare(
    `INSERT INTO products (id, sku, name, category_id, price_centavos, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run('prod-1', 'SKU-1', 'Iced Latte', UNCATEGORIZED_ID, 10000, NOW, NOW)
}

function insertSale(): void {
  insertUser()
  insertProduct()
  db.prepare(
    `INSERT INTO sales (id, receipt_no, cashier_id, cashier_name, subtotal_centavos,
       total_centavos, item_count, payment_method, amount_tendered_centavos, change_centavos, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'sale-1',
    'INV-20261209-0001',
    'user-1',
    'Admin User',
    10000,
    10000,
    1,
    'CASH',
    10000,
    0,
    NOW,
  )
  db.prepare(
    `INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, unit_price_centavos,
       quantity, line_total_centavos, position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run('item-1', 'sale-1', 'prod-1', 'Iced Latte', 'SKU-1', 10000, 1, 10000, 0)
}

describe('migration runner', () => {
  it('applies every migration and records it', () => {
    expect(getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION)

    const applied = db
      .prepare('SELECT version, name FROM schema_migrations ORDER BY version')
      .all<{ version: number; name: string }>()
    expect(applied).toEqual([
      { version: 1, name: '001_init' },
      { version: 2, name: '002_seed_defaults' },
      { version: 3, name: '003_product_variant_groups' },
    ])
  })

  it('creates every table from the schema', () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all<{ name: string }>()
      .map((row) => row.name)

    expect(tables).toEqual(
      expect.arrayContaining([
        'audit_log',
        'categories',
        'inventory_movements',
        'product_groups',
        'products',
        'receipt_sequences',
        'sale_items',
        'sales',
        'schema_migrations',
        'settings',
        'users',
      ]),
    )
  })

  it('is idempotent when run again', () => {
    const second = migrate(db)
    expect(second.applied).toEqual([])
    expect(second.from).toBe(LATEST_SCHEMA_VERSION)
    expect(second.to).toBe(LATEST_SCHEMA_VERSION)
  })

  it('seeds settings and the Uncategorized category without users', () => {
    const settings = db.prepare('SELECT COUNT(*) AS total FROM settings').get<{ total: number }>()
    expect(Number(settings?.total)).toBe(17)

    const schemaVersion = db
      .prepare("SELECT value FROM settings WHERE key = 'app.schemaVersion'")
      .get<{ value: string }>()
    expect(schemaVersion?.value).toBe(String(LATEST_SCHEMA_VERSION))

    const category = db
      .prepare('SELECT name, sort_order FROM categories WHERE id = ?')
      .get<{ name: string; sort_order: number }>(UNCATEGORIZED_ID)
    expect(category).toEqual({ name: 'Uncategorized', sort_order: 999 })

    const users = db.prepare('SELECT COUNT(*) AS total FROM users').get<{ total: number }>()
    expect(Number(users?.total)).toBe(0)
  })

  it('keeps recursive_triggers off so updated_at triggers cannot recurse', () => {
    const pragma = db.prepare('PRAGMA recursive_triggers').get<{ recursive_triggers: number }>()
    expect(Number(pragma?.recursive_triggers)).toBe(0)

    // An update must succeed and refresh updated_at exactly once.
    insertProduct()
    db.prepare("UPDATE products SET name = 'Iced Latte Large' WHERE id = 'prod-1'").run()
    const product = db
      .prepare('SELECT name, updated_at FROM products WHERE id = ?')
      .get<{ name: string; updated_at: string }>('prod-1')
    expect(product?.name).toBe('Iced Latte Large')
    expect(product?.updated_at).not.toBe(NOW)
  })
})

describe('immutability guards', () => {
  it('refuses to delete a sale', () => {
    insertSale()
    expect(() => db.exec("DELETE FROM sales WHERE id = 'sale-1'")).toThrow(/immutable/i)
  })

  it('refuses to edit sale financial fields', () => {
    insertSale()
    expect(() => db.exec("UPDATE sales SET total_centavos = 1 WHERE id = 'sale-1'")).toThrow(
      /immutable/i,
    )
  })

  it('refuses to edit or delete sale items', () => {
    insertSale()
    expect(() => db.exec("UPDATE sale_items SET quantity = 2 WHERE id = 'item-1'")).toThrow(
      /immutable/i,
    )
    expect(() => db.exec("DELETE FROM sale_items WHERE id = 'item-1'")).toThrow(/immutable/i)
  })

  it('refuses to edit or delete the inventory ledger and audit log', () => {
    insertUser()
    insertProduct()
    db.prepare(
      `INSERT INTO inventory_movements (id, product_id, type, quantity_delta, stock_before, stock_after, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run('move-1', 'prod-1', 'INITIAL', 10, 0, 10, NOW)
    db.prepare(
      `INSERT INTO audit_log (id, user_id, username, action, created_at) VALUES (?, ?, ?, ?, ?)`,
    ).run('audit-1', 'user-1', 'admin', 'TEST', NOW)

    expect(() =>
      db.exec("UPDATE inventory_movements SET stock_after = 9 WHERE id = 'move-1'"),
    ).toThrow(/append-only/i)
    expect(() => db.exec("DELETE FROM inventory_movements WHERE id = 'move-1'")).toThrow(
      /append-only/i,
    )
    expect(() => db.exec("UPDATE audit_log SET action = 'X' WHERE id = 'audit-1'")).toThrow(
      /append-only/i,
    )
    expect(() => db.exec("DELETE FROM audit_log WHERE id = 'audit-1'")).toThrow(/append-only/i)
  })
})

describe('sale integrity constraints', () => {
  it('enforces the total arithmetic identity', () => {
    insertUser()
    insertProduct()
    expect(() =>
      db
        .prepare(
          `INSERT INTO sales (id, receipt_no, cashier_id, cashier_name, subtotal_centavos,
             total_centavos, item_count, payment_method, amount_tendered_centavos, change_centavos, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('sale-bad', 'INV-X', 'user-1', 'Admin', 1000, 999, 1, 'CASH', 1000, 0, NOW),
    ).toThrow(/CHECK constraint failed/i)
  })

  it('enforces cash tendered/change consistency', () => {
    insertUser()
    expect(() =>
      db
        .prepare(
          `INSERT INTO sales (id, receipt_no, cashier_id, cashier_name, subtotal_centavos,
             total_centavos, item_count, payment_method, amount_tendered_centavos, change_centavos, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('sale-change', 'INV-Y', 'user-1', 'Admin', 1000, 1000, 1, 'CASH', 1000, 99, NOW),
    ).toThrow(/CHECK constraint failed/i)
  })
})
