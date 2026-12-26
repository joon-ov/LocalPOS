import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { migrate } from '../../src/main/db/migrate'
import { AppError } from '../../src/shared/errors'
import { UNCATEGORIZED_CATEGORY_ID } from '../../src/shared/products'
import type { Category, Product, Result } from '../../src/shared/types'
import type { ProductCreateInput } from '../../src/shared/schemas'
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
import type { Actor } from '../../src/main/services/actor'
import { registerIpc } from '../../src/main/ipc'
import type { IpcContext } from '../../src/main/ipc/context'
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
  dialog: {
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  },
}))

const ACTOR: Actor = { id: 'u-admin', username: 'admin' }
const TRUSTED_URL = 'file:///app/out/renderer/index.html'

const unusedTranscoder: ImageTranscoder = {
  transcode: () => Promise.reject(new Error('not used')),
}

const logger: Logger = { info: () => {}, warn: () => {}, error: () => {} }

let db: DatabasePort
let settings: SettingsService
let audit: AuditService
let sessions: SessionService
let images: ImageService
let categories: CategoryService
let products: ProductService
let userData: string

function capture(fn: () => unknown): AppError {
  try {
    fn()
  } catch (error) {
    if (error instanceof AppError) return error
    throw error
  }
  throw new Error('Expected an AppError')
}

function insertUser(id: string, role: 'ADMIN' | 'CASHIER'): void {
  db.prepare(
    `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
       must_change_password, is_active, failed_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'x', 0, 1, 0, 'now', 'now')`,
  ).run(id, id, id, id, role)
}

function makeCategory(name = 'Coffee'): Category {
  return categories.create({ name }, ACTOR)
}

function productInput(
  categoryId: string,
  overrides: Partial<ProductCreateInput> = {},
): ProductCreateInput {
  return {
    name: 'Iced Latte',
    sku: 'COF-001',
    categoryId,
    priceCentavos: 12000,
    costCentavos: 4500,
    initialStock: 20,
    trackInventory: true,
    isActive: true,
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
  userData = mkdtempSync(join(tmpdir(), 'pos-catalog-'))
  images = new ImageService(userData, unusedTranscoder)
  categories = new CategoryService(db, audit)
  products = new ProductService(db, settings, audit, images)
  const groups = new ProductGroupService(db, settings, audit, images, products)
  insertUser(ACTOR.id, 'ADMIN')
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
    inventory: new InventoryService(db, audit),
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
    userDataPath: userData,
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

describe('categories', () => {
  it('lists the seeded Uncategorized bucket', () => {
    const list = categories.list()
    expect(list.map((c) => c.id)).toContain(UNCATEGORIZED_CATEGORY_ID)
    expect(list.find((c) => c.id === UNCATEGORIZED_CATEGORY_ID)?.name).toBe('Uncategorized')
  })

  it('creates trimmed categories and rejects case-insensitive duplicates', () => {
    const coffee = categories.create({ name: '  Coffee ' }, ACTOR)
    expect(coffee.name).toBe('Coffee')
    expect(coffee.isActive).toBe(true)

    const duplicate = capture(() => categories.create({ name: 'coffee' }, ACTOR))
    expect(duplicate.code).toBe('CONFLICT')
    expect(duplicate.fields?.name).toMatch(/already exists/)
  })

  it('renames a category and blocks duplicate names', () => {
    const drinks = makeCategory('Drinks')
    makeCategory('Snacks')
    const renamed = categories.update({ id: drinks.id, name: 'Beverages' }, ACTOR)
    expect(renamed.name).toBe('Beverages')

    const conflict = capture(() => categories.update({ id: renamed.id, name: 'snacks' }, ACTOR))
    expect(conflict.code).toBe('CONFLICT')
  })

  it('cannot archive a category with active products or the system bucket', () => {
    const coffee = makeCategory('Coffee')
    products.create(productInput(coffee.id), ACTOR)

    const blocked = capture(() => categories.setActive({ id: coffee.id, active: false }, ACTOR))
    expect(blocked.code).toBe('CONFLICT')
    expect(blocked.message).toMatch(/active product/)

    const system = capture(() =>
      categories.setActive({ id: UNCATEGORIZED_CATEGORY_ID, active: false }, ACTOR),
    )
    expect(system.code).toBe('CONFLICT')
  })

  it('archives and restores a category once its active products are archived', () => {
    const coffee = makeCategory('Coffee')
    const product = products.create(productInput(coffee.id), ACTOR)
    products.setActive({ id: product.id, active: false }, ACTOR)

    const archived = categories.setActive({ id: coffee.id, active: false }, ACTOR)
    expect(archived.isActive).toBe(false)
    expect(categories.list({ includeArchived: true }).some((c) => c.id === coffee.id)).toBe(true)
    expect(categories.list().some((c) => c.id === coffee.id)).toBe(false)

    expect(categories.setActive({ id: coffee.id, active: true }, ACTOR).isActive).toBe(true)
  })
})

describe('products', () => {
  it('creates a tracked product with one INITIAL movement and centavo amounts', () => {
    const coffee = makeCategory('Coffee')
    const product = products.create(productInput(coffee.id), ACTOR)

    expect(product.stockQty).toBe(20)
    expect(product.priceCentavos).toBe(12000)
    expect(product.costCentavos).toBe(4500)
    expect(product.lowStockThreshold).toBe(5)
    expect(product.stockState).toBe('IN_STOCK')

    const rows = movements(product.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      type: 'INITIAL',
      quantity_delta: 20,
      stock_before: 0,
      stock_after: 20,
    })
  })

  it('ignores initial stock for untracked products', () => {
    const coffee = makeCategory('Coffee')
    const product = products.create(
      productInput(coffee.id, { trackInventory: false, initialStock: 50 }),
      ACTOR,
    )
    expect(product.stockQty).toBe(0)
    expect(product.stockState).toBe('UNTRACKED')
    expect(movements(product.id)).toHaveLength(0)
  })

  it('rejects a duplicate SKU that differs only by case', () => {
    const coffee = makeCategory('Coffee')
    products.create(productInput(coffee.id, { sku: 'COF-001' }), ACTOR)
    const duplicate = capture(() =>
      products.create(productInput(coffee.id, { sku: 'cof-001', name: 'Other' }), ACTOR),
    )
    expect(duplicate.code).toBe('CONFLICT')
    expect(duplicate.fields?.sku).toMatch(/already used/)
  })

  it('updates price without touching stock, movements or history', () => {
    const coffee = makeCategory('Coffee')
    const created = products.create(productInput(coffee.id), ACTOR)

    const updated = products.update(
      {
        id: created.id,
        name: created.name,
        sku: created.sku,
        categoryId: created.categoryId,
        priceCentavos: 13000,
        costCentavos: created.costCentavos,
        lowStockThreshold: created.lowStockThreshold,
        trackInventory: true,
        isActive: true,
        imagePath: created.imagePath,
        thumbPath: created.thumbPath,
      },
      ACTOR,
    )

    expect(updated.priceCentavos).toBe(13000)
    expect(updated.stockQty).toBe(20)
    expect(movements(created.id)).toHaveLength(1)
  })

  it('filters active by default, searches name/SKU, and restores archived products', () => {
    const coffee = makeCategory('Coffee')
    const latte = products.create(productInput(coffee.id, { name: 'Iced Latte', sku: 'COF-001' }), ACTOR)
    products.create(productInput(coffee.id, { name: 'Espresso', sku: 'COF-002' }), ACTOR)

    expect(products.list({ query: 'latte' }).map((p) => p.id)).toEqual([latte.id])
    expect(products.list({ query: 'cof-002' })).toHaveLength(1)
    expect(products.list({ categoryId: coffee.id })).toHaveLength(2)

    products.setActive({ id: latte.id, active: false }, ACTOR)
    expect(products.list({ query: 'latte' })).toHaveLength(0)
    expect(products.list({ active: false }).map((p) => p.id)).toEqual([latte.id])

    products.setActive({ id: latte.id, active: true }, ACTOR)
    expect(products.list({ query: 'latte' })).toHaveLength(1)
  })

  it('rejects creating or restoring into an archived category', () => {
    const coffee = makeCategory('Coffee')
    const archivedCategory = makeCategory('Retired')
    categories.setActive({ id: archivedCategory.id, active: false }, ACTOR)

    const error = capture(() => products.create(productInput(archivedCategory.id), ACTOR))
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fields?.categoryId).toMatch(/active category/)

    const product = products.create(productInput(coffee.id), ACTOR)
    products.setActive({ id: product.id, active: false }, ACTOR)
    categories.setActive({ id: coffee.id, active: false }, ACTOR)
    const restoreError = capture(() => products.setActive({ id: product.id, active: true }, ACTOR))
    expect(restoreError.code).toBe('VALIDATION_ERROR')
  })

  it('blocks hard delete while referenced and allows it for an archived, unused product', () => {
    const coffee = makeCategory('Coffee')

    const tracked = products.create(productInput(coffee.id), ACTOR)
    products.setActive({ id: tracked.id, active: false }, ACTOR)
    const blocked = capture(() => products.delete({ id: tracked.id }, ACTOR))
    expect(blocked.code).toBe('CONFLICT')

    const untracked = products.create(
      productInput(coffee.id, { sku: 'UN-001', name: 'Sticker', trackInventory: false, initialStock: 0 }),
      ACTOR,
    )
    products.setActive({ id: untracked.id, active: false }, ACTOR)
    expect(products.delete({ id: untracked.id }, ACTOR)).toEqual({ ok: true })
    expect(capture(() => products.get({ id: untracked.id })).code).toBe('NOT_FOUND')
  })

  it('requires the image and thumbnail files to exist before saving', () => {
    const coffee = makeCategory('Coffee')
    const error = capture(() =>
      products.create(
        productInput(coffee.id, {
          imagePath: 'images/products/11111111-1111-1111-1111-111111111111.webp',
          thumbPath: 'images/products/thumbs/22222222-2222-2222-2222-222222222222.webp',
        }),
        ACTOR,
      ),
    )
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fields?.imagePath).toMatch(/no longer available/)
  })

  it('keeps referenced image files and removes them on delete', () => {
    const coffee = makeCategory('Coffee')
    const imagePath = 'images/products/11111111-1111-1111-1111-111111111111.webp'
    const thumbPath = 'images/products/thumbs/22222222-2222-2222-2222-222222222222.webp'
    mkdirSync(join(userData, 'images/products/thumbs'), { recursive: true })
    writeFileSync(join(userData, imagePath), 'full')
    writeFileSync(join(userData, thumbPath), 'thumb')

    const product = products.create(
      productInput(coffee.id, { trackInventory: false, initialStock: 0, imagePath, thumbPath }),
      ACTOR,
    )
    expect(product.imagePath).toBe(imagePath)
    expect(existsSync(join(userData, imagePath))).toBe(true)

    products.setActive({ id: product.id, active: false }, ACTOR)
    products.delete({ id: product.id }, ACTOR)
    expect(existsSync(join(userData, imagePath))).toBe(false)
    expect(existsSync(join(userData, thumbPath))).toBe(false)
  })

  it('audits create/update/archive with before/after values and no secrets', () => {
    const coffee = makeCategory('Coffee')
    const product = products.create(productInput(coffee.id), ACTOR)
    products.update(
      {
        id: product.id,
        name: product.name,
        sku: product.sku,
        categoryId: product.categoryId,
        priceCentavos: 13000,
        costCentavos: product.costCentavos,
        lowStockThreshold: product.lowStockThreshold,
        trackInventory: true,
        isActive: true,
        imagePath: null,
        thumbPath: null,
      },
      ACTOR,
    )
    products.setActive({ id: product.id, active: false }, ACTOR)

    const rows = db
      .prepare("SELECT action, details FROM audit_log WHERE entity = 'product' ORDER BY rowid")
      .all<{ action: string; details: string }>()
    const actions = rows.map((row) => row.action)
    expect(actions).toEqual(['PRODUCT_CREATED', 'PRODUCT_UPDATED', 'PRODUCT_ARCHIVED'])
    expect(rows[1]?.details).toContain('"before"')
    expect(rows[1]?.details).toContain('"after"')
    expect(rows[1]?.details).toContain('13000')
    expect(JSON.stringify(rows)).not.toMatch(/password|scrypt/)
  })
})

describe('catalog IPC permissions', () => {
  it('lets any signed-in user read products but blocks Cashiers from managing them', async () => {
    const coffee = makeCategory('Coffee')
    const product = products.create(productInput(coffee.id), ACTOR)

    sessions.start({
      id: 'u-cashier',
      username: 'u-cashier',
      fullName: 'Cara Cashier',
      role: 'CASHIER',
      mustChangePassword: false,
    })

    const list = await invoke<Product[]>('products.list', {})
    expect(list.ok).toBe(true)
    if (list.ok) expect(list.data.map((p) => p.id)).toContain(product.id)

    const denied = await invoke('products.create', productInput(coffee.id, { sku: 'COF-999' }))
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN')

    const denyCategory = await invoke('categories.create', { name: 'New' })
    expect(denyCategory.ok).toBe(false)
    if (!denyCategory.ok) expect(denyCategory.error.code).toBe('FORBIDDEN')
  })

  it('allows a Manager to create a product through IPC', async () => {
    const coffee = makeCategory('Coffee')
    sessions.start({
      id: ACTOR.id,
      username: ACTOR.username,
      fullName: 'Ana Admin',
      role: 'ADMIN',
      mustChangePassword: false,
    })

    db.prepare("UPDATE users SET role = 'ADMIN' WHERE id = ?").run(ACTOR.id)

    const result = await invoke<Product>('products.create', productInput(coffee.id))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.sku).toBe('COF-001')
  })
})
