import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { getSchemaVersion, MIGRATIONS, migrate } from '../../src/main/db/migrate'
import type { Logger } from '../../src/main/logger'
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
import type { SaleActor } from '../../src/main/services/sale.service'
import { SessionService } from '../../src/main/services/session.service'
import { SettingsService } from '../../src/main/services/settings.service'
import { UNCATEGORIZED_CATEGORY_ID } from '../../src/shared/products'
import type { GroupCreateInput } from '../../src/shared/schemas'
import type { Product, ProductGroup, Result } from '../../src/shared/types'
import { registerIpc } from '../../src/main/ipc'
import type { IpcContext } from '../../src/main/ipc/context'

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, input: unknown) => Promise<unknown>>(),
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, input: unknown) => Promise<unknown>): void => {
      handlers.set(channel, handler)
    },
  },
  dialog: {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  },
}))

const TRUSTED_URL = 'file:///app/out/renderer/index.html'
const unusedTranscoder: ImageTranscoder = {
  transcode: () => Promise.reject(new Error('not used')),
}
const logger: Logger = { info: () => {}, warn: () => {}, error: () => {} }
const MANAGER_ACTOR: SaleActor = {
  id: 'u-manager',
  username: 'manager',
  fullName: 'Mia Manager',
  role: 'MANAGER',
}
const CASHIER_ACTOR: SaleActor = {
  id: 'u-cashier',
  username: 'cashier',
  fullName: 'Cara Cashier',
  role: 'CASHIER',
}
const ADMIN_ACTOR: SaleActor = {
  id: 'u-admin',
  username: 'admin',
  fullName: 'Ana Admin',
  role: 'ADMIN',
}

let db: DatabasePort
let settings: SettingsService
let audit: AuditService
let sessions: SessionService
let products: ProductService
let groups: ProductGroupService
let sales: SaleService
let inventory: InventoryService
let categories: CategoryService

function insertUser(id: string, role: 'ADMIN' | 'MANAGER' | 'CASHIER'): void {
  db.prepare(
    `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
       must_change_password, is_active, failed_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'x', 0, 1, 0, 'now', 'now')`,
  ).run(id, id, id, id, role)
}

async function invoke<T>(
  channel: string,
  input?: unknown,
  session: { user: { id: string } } | null = null,
): Promise<Result<T>> {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`Channel not registered: ${channel}`)
  // Sign in through the real SessionService so the guard sees the role.
  if (session) {
    const user = db
      .prepare('SELECT id, username, full_name, role FROM users WHERE id = ?')
      .get<{ id: string; username: string; full_name: string; role: 'ADMIN' | 'MANAGER' | 'CASHIER' }>(
        session.user.id,
      )
    if (user) {
      sessions.start({
        id: user.id,
        username: user.username,
        fullName: user.full_name,
        role: user.role,
        mustChangePassword: false,
      })
    }
  } else {
    sessions.clear()
  }
  return (await handler({ senderFrame: { url: TRUSTED_URL } }, input)) as Result<T>
}

function sessionFor(userId: string): { user: { id: string } } {
  return { user: { id: userId } }
}

function groupInput(overrides: Partial<GroupCreateInput> = {}): GroupCreateInput {
  return {
    name: 'Iced Latte',
    optionAxis: 'Size',
    categoryId: UNCATEGORIZED_CATEGORY_ID,
    variants: [
      {
        variantLabel: 'Small',
        sku: 'COF-SM',
        priceCentavos: 10_000,
        costCentavos: 3_500,
        initialStock: 20,
        lowStockThreshold: 5,
        trackInventory: true,
        isActive: true,
      },
      {
        variantLabel: 'Medium',
        sku: 'COF-MD',
        priceCentavos: 12_000,
        costCentavos: 4_000,
        initialStock: 15,
        lowStockThreshold: 5,
        trackInventory: true,
        isActive: true,
      },
      {
        variantLabel: 'Large',
        sku: 'COF-LG',
        priceCentavos: 14_000,
        costCentavos: 4_500,
        initialStock: 10,
        lowStockThreshold: 5,
        trackInventory: true,
        isActive: true,
      },
    ],
    ...overrides,
  }
}

function movements(productId: string) {
  return db
    .prepare('SELECT * FROM inventory_movements WHERE product_id = ? ORDER BY rowid')
    .all<{ type: string; quantity_delta: number; stock_before: number; stock_after: number }>(
      productId,
    )
}

function stock(productId: string): number {
  return Number(
    db.prepare('SELECT stock_qty FROM products WHERE id = ?').get<{ stock_qty: number }>(productId)
      ?.stock_qty ?? 0,
  )
}

function assertI01(productId: string): void {
  const sum = db
    .prepare(
      'SELECT COALESCE(SUM(quantity_delta), 0) AS total FROM inventory_movements WHERE product_id = ?',
    )
    .get<{ total: number }>(productId)
  expect(Number(sum?.total ?? 0)).toBe(stock(productId))
}

function auditActions(): string[] {
  return db
    .prepare('SELECT action FROM audit_log ORDER BY rowid')
    .all<{ action: string }>()
    .map((row) => row.action)
}

function assertSuccess<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Expected ok, got ${result.error.code}: ${result.error.message}`)
  return result.data
}

beforeEach(() => {
  handlers.clear()
  db = openDatabase(':memory:')
  migrate(db)
  settings = new SettingsService(db)
  audit = new AuditService(db)
  sessions = new SessionService(settings)
  const images = new ImageService(mkdtempSync(join(tmpdir(), 'pos-variants-')), unusedTranscoder)
  categories = new CategoryService(db, audit)
  products = new ProductService(db, settings, audit, images)
  groups = new ProductGroupService(db, settings, audit, images, products)
  inventory = new InventoryService(db, audit)
  sales = new SaleService(db, settings, audit)
  insertUser(ADMIN_ACTOR.id, 'ADMIN')
  insertUser(MANAGER_ACTOR.id, 'MANAGER')
  insertUser(CASHIER_ACTOR.id, 'CASHIER')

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
    trustedOrigins: [TRUSTED_URL],
    appVersion: '0.2.0',
    dbPath: ':memory:',
    isPackaged: false,
    platform: 'darwin',
    userDataPath: '',
    logPath: '',
    pickLogo: async () => ({ cancelled: true }),
    pickBackupDestination: async () => null,
    pickRestoreFolder: async () => null,
  }
  registerIpc(context)
})

afterEach(() => {
  db.close()
})

describe('AC-VAR-01: group creation', () => {
  it('writes one group row, three variant rows, INITIAL movements and audits in one transaction', async () => {
    const result = await invoke<ProductGroup>(
      'groups.create',
      groupInput(),
      sessionFor(MANAGER_ACTOR.id),
    )
    expect(result.ok).toBe(true)
    const group = assertSuccess(result)
    expect(group.name).toBe('Iced Latte')
    expect(group.optionAxis).toBe('Size')
    expect(group.isActive).toBe(true)
    expect(group.variants).toHaveLength(3)
    expect(group.variants.map((v) => v.name)).toEqual([
      'Iced Latte (Small)',
      'Iced Latte (Medium)',
      'Iced Latte (Large)',
    ])
    expect(group.variants.map((v) => v.priceCentavos)).toEqual([10_000, 12_000, 14_000])
    expect(products.list()).toHaveLength(3)

    for (const variant of group.variants) {
      expect(variant.groupId).toBe(group.id)
      expect(variant.groupName).toBe('Iced Latte')
      expect(variant.variantPosition).toBeGreaterThanOrEqual(0)
      expect(movements(variant.id)).toMatchObject([
        { type: 'INITIAL', quantity_delta: variant.stockQty, stock_before: 0 },
      ])
      assertI01(variant.id)
    }
    expect(auditActions()).toContain('PRODUCT_GROUP_CREATED')
    expect(auditActions().filter((action) => action === 'PRODUCT_CREATED')).toHaveLength(3)
  })
})

describe('AC-VAR-02: uniqueness and rollback', () => {
  it('rejects a duplicate SKU against a standalone product and writes nothing', async () => {
    products.create(
      {
        name: 'Plain Coffee',
        sku: 'COF-SM',
        categoryId: UNCATEGORIZED_CATEGORY_ID,
        priceCentavos: 9_000,
        costCentavos: 3_000,
        initialStock: 5,
        lowStockThreshold: 5,
        trackInventory: true,
        isActive: true,
      },
      { id: ADMIN_ACTOR.id, username: ADMIN_ACTOR.username },
    )
    const result = await invoke<ProductGroup>(
      'groups.create',
      groupInput(),
      sessionFor(MANAGER_ACTOR.id),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('CONFLICT')
      expect(result.error.fields?.['variants.0.sku']).toBe(
        'SKU COF-SM is already used by Plain Coffee.',
      )
    }
    expect(groups.list()).toHaveLength(0)
    expect(
      db.prepare('SELECT COUNT(*) AS total FROM products').get<{ total: number }>()?.total,
    ).toBe(1)
  })

  it('rejects duplicate variant labels case-insensitively with an inline field error', async () => {
    const result = await invoke<ProductGroup>(
      'groups.create',
      groupInput({
        variants: [
          groupInput().variants[0]!,
          groupInput().variants[1]!,
          { ...groupInput().variants[2]!, variantLabel: 'medium' },
        ],
      }),
      sessionFor(MANAGER_ACTOR.id),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('CONFLICT')
      expect(result.error.fields?.['variants.2.variantLabel']).toBe(
        "Size 'medium' already exists in Iced Latte.",
      )
    }
    expect(groups.list()).toHaveLength(0)
    expect(db.prepare('SELECT COUNT(*) AS total FROM products').get<{ total: number }>()?.total).toBe(
      0,
    )
  })

  it('rejects fewer than two variants on creation', async () => {
    const result = await invoke<ProductGroup>(
      'groups.create',
      groupInput({ variants: [groupInput().variants[0]!] }),
      sessionFor(MANAGER_ACTOR.id),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('VALIDATION_ERROR')
    expect(groups.list()).toHaveLength(0)
  })
})

describe('AC-VAR-03 / AC-VAR-04 / AC-VAR-08: independent sales and void', () => {
  it('decrements two variants independently and restores exact quantities on void', async () => {
    const group = assertSuccess(
      await invoke<ProductGroup>('groups.create', groupInput(), sessionFor(MANAGER_ACTOR.id)),
    )
    const [small, medium] = group.variants
    expect(small).toBeDefined()
    expect(medium).toBeDefined()

    const finalized = assertSuccess(
      await invoke<{ saleId: string; receiptNo: string }>(
        'sales.finalize',
        {
          items: [
            { productId: small!.id, quantity: 2 },
            { productId: medium!.id, quantity: 1 },
          ],
          discount: { type: 'NONE', value: 0 },
          expected: {
            subtotalCentavos: 32_000,
            discountCentavos: 0,
            taxCentavos: 3_840,
            totalCentavos: 35_840,
          },
          payment: { method: 'CASH', amountTenderedCentavos: 40_000 },
        },
        sessionFor(CASHIER_ACTOR.id),
      ),
    )

    expect(stock(small!.id)).toBe(18)
    expect(stock(medium!.id)).toBe(14)
    expect(stock(group.variants[2]!.id)).toBe(10)
    assertI01(small!.id)
    assertI01(medium!.id)

    const items = db
      .prepare(
        'SELECT product_id, product_name, sku, unit_price_centavos, quantity FROM sale_items WHERE sale_id = ? ORDER BY position',
      )
      .all<{
        product_id: string
        product_name: string
        sku: string
        unit_price_centavos: number
        quantity: number
      }>(finalized.saleId)
    expect(items).toEqual([
      {
        product_id: small!.id,
        product_name: 'Iced Latte (Small)',
        sku: 'COF-SM',
        unit_price_centavos: 10_000,
        quantity: 2,
      },
      {
        product_id: medium!.id,
        product_name: 'Iced Latte (Medium)',
        sku: 'COF-MD',
        unit_price_centavos: 12_000,
        quantity: 1,
      },
    ])

    assertSuccess(
      await invoke(
        'sales.void',
        { saleId: finalized.saleId, reason: 'Wrong size ordered', confirmWord: 'VOID' },
        sessionFor(MANAGER_ACTOR.id),
      ),
    )
    expect(stock(small!.id)).toBe(20)
    expect(stock(medium!.id)).toBe(15)
    for (const [variant, quantity] of [
      [small!, 2],
      [medium!, 1],
    ] as const) {
      const returns = movements(variant.id).filter((m) => m.type === 'VOID_RETURN')
      expect(returns).toHaveLength(1)
      expect(returns[0]?.quantity_delta).toBe(quantity)
      assertI01(variant.id)
    }
  })
})

describe('AC-VAR-05: snapshot immutability', () => {
  it('group rename and variant repricing do not alter sale lines', async () => {
    const group = assertSuccess(
      await invoke<ProductGroup>('groups.create', groupInput(), sessionFor(MANAGER_ACTOR.id)),
    )
    const small = group.variants[0]!
    const finalized = assertSuccess(
      await invoke<{ saleId: string }>(
        'sales.finalize',
        {
          items: [{ productId: small.id, quantity: 1 }],
          discount: { type: 'NONE', value: 0 },
          expected: {
            subtotalCentavos: 10_000,
            discountCentavos: 0,
            taxCentavos: 1_200,
            totalCentavos: 11_200,
          },
          payment: { method: 'CASH', amountTenderedCentavos: 20_000 },
        },
        sessionFor(CASHIER_ACTOR.id),
      ),
    )

    assertSuccess(
      await invoke(
        'groups.update',
        {
          id: group.id,
          name: 'Iced Latte Supreme',
          optionAxis: 'Size',
          categoryId: UNCATEGORIZED_CATEGORY_ID,
        },
        sessionFor(MANAGER_ACTOR.id),
      ),
    )
    assertSuccess(
      await invoke(
        'variant.update',
        {
          id: small.id,
          variantLabel: 'Small',
          sku: 'COF-SM',
          priceCentavos: 15_000,
          costCentavos: 3_500,
          trackInventory: true,
          isActive: true,
        },
        sessionFor(MANAGER_ACTOR.id),
      ),
    )

    const line = db
      .prepare('SELECT product_name, unit_price_centavos FROM sale_items WHERE sale_id = ?')
      .get<{ product_name: string; unit_price_centavos: number }>(finalized.saleId)
    expect(line).toEqual({ product_name: 'Iced Latte (Small)', unit_price_centavos: 10_000 })
    const updated = products.get({ id: small.id })
    expect(updated.name).toBe('Iced Latte Supreme (Small)')
    expect(updated.priceCentavos).toBe(15_000)
  })
})

describe('AC-VAR-06: archive, restore and lifecycle guards', () => {
  it('archives all variants with the group and requires an active category on restore', async () => {
    const group = assertSuccess(
      await invoke<ProductGroup>('groups.create', groupInput(), sessionFor(MANAGER_ACTOR.id)),
    )
    const coffee = categories.create({ name: 'Coffee' }, { id: MANAGER_ACTOR.id, username: 'manager' })
    assertSuccess(
      await invoke(
        'groups.update',
        {
          id: group.id,
          name: 'Iced Latte',
          optionAxis: 'Size',
          categoryId: coffee.id,
        },
        sessionFor(MANAGER_ACTOR.id),
      ),
    )
    assertSuccess(
      await invoke('groups.archive', { id: group.id }, sessionFor(MANAGER_ACTOR.id)),
    )
    expect(products.list()).toHaveLength(0)
    expect(auditActions()).toContain('PRODUCT_GROUP_ARCHIVED')
    expect(auditActions().filter((action) => action === 'PRODUCT_ARCHIVED')).toHaveLength(3)

    categories.setActive({ id: coffee.id, active: false }, { id: MANAGER_ACTOR.id, username: 'manager' })
    const blocked = await invoke('groups.restore', { id: group.id }, sessionFor(MANAGER_ACTOR.id))
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.error.message).toBe('Restore the category first.')

    categories.setActive({ id: coffee.id, active: true }, { id: MANAGER_ACTOR.id, username: 'manager' })
    assertSuccess(
      await invoke('groups.restore', { id: group.id }, sessionFor(MANAGER_ACTOR.id)),
    )
    expect(products.list()).toHaveLength(3)
    expect(auditActions()).toContain('PRODUCT_GROUP_RESTORED')
  })

  it('supports variant add/archive/restore/delete and blocks direct product update or category override', async () => {
    const group = assertSuccess(
      await invoke<ProductGroup>('groups.create', groupInput(), sessionFor(MANAGER_ACTOR.id)),
    )
    const added = assertSuccess(
      await invoke<Product>(
        'variant.create',
        {
          groupId: group.id,
          variantLabel: 'XL',
          sku: 'COF-XL',
          priceCentavos: 16_000,
          costCentavos: 5_000,
          initialStock: 0,
          trackInventory: true,
          isActive: true,
        },
        sessionFor(MANAGER_ACTOR.id),
      ),
    )
    expect(added.name).toBe('Iced Latte (XL)')
    assertI01(added.id)

    const directUpdate = await invoke(
      'products.update',
      {
        id: added.id,
        name: 'Hacked',
        sku: 'COF-XL',
        categoryId: UNCATEGORIZED_CATEGORY_ID,
        priceCentavos: 1,
        costCentavos: 0,
        trackInventory: true,
        isActive: true,
      },
      sessionFor(MANAGER_ACTOR.id),
    )
    expect(directUpdate.ok).toBe(false)

    assertSuccess(await invoke('variant.archive', { id: added.id }, sessionFor(MANAGER_ACTOR.id)))
    expect(products.get({ id: added.id }).isActive).toBe(false)
    // Group stays active when its last active variant is archived (OQ-49).
    expect(groups.get({ id: group.id }).isActive).toBe(true)

    assertSuccess(await invoke('variant.restore', { id: added.id }, sessionFor(MANAGER_ACTOR.id)))
    expect(products.get({ id: added.id }).isActive).toBe(true)

    assertSuccess(await invoke('variant.archive', { id: added.id }, sessionFor(MANAGER_ACTOR.id)))
    assertSuccess(
      await invoke('products.delete', { id: added.id }, sessionFor(ADMIN_ACTOR.id)),
    )
    expect(groups.get({ id: group.id }).variants).toHaveLength(3)
  })

  it('deletes an unused archived group for Admin but refuses a group with stock history', async () => {
    const group = assertSuccess(
      await invoke<ProductGroup>('groups.create', groupInput(), sessionFor(MANAGER_ACTOR.id)),
    )
    await invoke('groups.archive', { id: group.id }, sessionFor(MANAGER_ACTOR.id))
    const blocked = await invoke('groups.delete', { id: group.id }, sessionFor(ADMIN_ACTOR.id))
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) expect(blocked.error.code).toBe('CONFLICT')

    // A group whose variants have no INITIAL movements can be deleted once archived.
    const unused = assertSuccess(
      await invoke<ProductGroup>(
        'groups.create',
        groupInput({
          name: 'Unused Tea',
          variants: groupInput().variants.map((variant) => ({
            ...variant,
            sku: variant.sku.replace('COF-', 'TEA-'),
            initialStock: 0,
          })),
        }),
        sessionFor(MANAGER_ACTOR.id),
      ),
    )
    await invoke('groups.archive', { id: unused.id }, sessionFor(MANAGER_ACTOR.id))
    assertSuccess(await invoke('groups.delete', { id: unused.id }, sessionFor(ADMIN_ACTOR.id)))
    expect(groups.list({ includeArchived: true })).toHaveLength(1)
    expect(auditActions()).toContain('PRODUCT_GROUP_DELETED')
  })
})

describe('AC-VAR-09: forward-only v1 upgrade', () => {
  it('preserves all existing rows, receipts and ledger rows and gets migrated only once', () => {
    const upgraded = openDatabase(':memory:')
    const now = new Date().toISOString()
    try {
      upgraded.exec(MIGRATIONS[0]!.sql)
      upgraded.exec(MIGRATIONS[1]!.sql)
      upgraded
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(1, '001_init', now)
      upgraded
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(2, '002_seed_defaults', now)

      upgraded
        .prepare(
          `INSERT INTO users (id, username, username_norm, full_name, role, password_hash, created_at, updated_at)
           VALUES ('u-1', 'admin', 'admin', 'Admin', 'ADMIN', 'x', ?, ?)`,
        )
        .run(now, now)
      upgraded
        .prepare(
          `INSERT INTO products (id, sku, name, category_id, price_centavos, cost_centavos, stock_qty, created_at, updated_at)
           VALUES ('p-1', 'OLD-1', 'Legacy Latte', ?, 9000, 3000, 7, ?, ?)`,
        )
        .run(UNCATEGORIZED_CATEGORY_ID, now, now)
      upgraded
        .prepare(
          `INSERT INTO inventory_movements
             (id, product_id, type, quantity_delta, stock_before, stock_after, reason, created_at)
           VALUES ('m-1', 'p-1', 'INITIAL', 7, 0, 7, 'Initial stock', ?)`,
        )
        .run(now)

      expect(getSchemaVersion(upgraded)).toBe(2)
      const result = migrate(upgraded)
      expect(result).toEqual({ from: 2, to: 3, applied: [3] })
      expect(migrate(upgraded).applied).toEqual([])

      const product = upgraded
        .prepare('SELECT group_id, variant_label, variant_position, stock_qty FROM products WHERE id = ?')
        .get<{
          group_id: string | null
          variant_label: string | null
          variant_position: number
          stock_qty: number
        }>('p-1')
      expect(product).toEqual({
        group_id: null,
        variant_label: null,
        variant_position: 0,
        stock_qty: 7,
      })
      expect(upgraded.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
    } finally {
      upgraded.close()
    }
  })
})

describe('AC-VAR-10: audit and permission matrix', () => {
  it('returns FORBIDDEN for Cashiers on every group/variant write channel', async () => {
    const group = groups.create(groupInput(), { id: MANAGER_ACTOR.id, username: 'manager' })
    const groupCreatedAudits = auditActions().filter(
      (action) => action === 'PRODUCT_GROUP_CREATED',
    ).length
    const writes: [string, unknown][] = [
      ['groups.create', groupInput({ name: 'Other' })],
      ['groups.update', { id: group.id, name: 'Other', optionAxis: 'Size', categoryId: UNCATEGORIZED_CATEGORY_ID }],
      ['groups.archive', { id: group.id }],
      ['groups.restore', { id: group.id }],
      ['groups.delete', { id: group.id }],
      ['variant.create', { groupId: group.id, ...groupInput().variants[0]! }],
      ['variant.update', { id: group.variants[0]!.id, ...groupInput().variants[0]! }],
      ['variant.archive', { id: group.variants[0]!.id }],
      ['variant.restore', { id: group.variants[0]!.id }],
    ]
    for (const [channel, input] of writes) {
      const result = await invoke(channel, input, sessionFor(CASHIER_ACTOR.id))
      expect(result.ok, channel).toBe(false)
      if (!result.ok) expect(result.error.code, channel).toBe('FORBIDDEN')
    }
    expect(
      auditActions().filter((action) => action === 'PRODUCT_GROUP_CREATED'),
    ).toHaveLength(groupCreatedAudits)
  })

  it('allows authenticated reads and records group/variant audits', async () => {
    const group = assertSuccess(
      await invoke<ProductGroup>('groups.create', groupInput(), sessionFor(MANAGER_ACTOR.id)),
    )
    expect(
      assertSuccess(await invoke<ProductGroup[]>('groups.list', {}, sessionFor(CASHIER_ACTOR.id))),
    ).toHaveLength(1)
    expect(
      assertSuccess(
        await invoke<ProductGroup>('groups.get', { id: group.id }, sessionFor(CASHIER_ACTOR.id)),
      ).variants,
    ).toHaveLength(3)
    expect(
      assertSuccess(
        await invoke<Product>('variant.update', {
          id: group.variants[0]!.id,
          variantLabel: 'Small',
          sku: 'COF-SM',
          priceCentavos: 11_000,
          costCentavos: 3_500,
          trackInventory: true,
          isActive: true,
        }, sessionFor(MANAGER_ACTOR.id)),
      ).priceCentavos,
    ).toBe(11_000)
    expect(auditActions()).toContain('PRODUCT_UPDATED')
  })
})
