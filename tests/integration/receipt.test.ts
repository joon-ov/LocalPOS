import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { migrate } from '../../src/main/db/migrate'
import type { Logger } from '../../src/main/logger'
import { AuditService } from '../../src/main/services/audit.service'
import { ImageService } from '../../src/main/services/image.service'
import type { ImageTranscoder } from '../../src/main/services/image.service'
import { ProductService } from '../../src/main/services/product.service'
import {
  ReceiptExportService,
  type ChooseReceiptPath,
  type ReceiptRendererPort,
} from '../../src/main/services/receipt.service'
import { SaleService } from '../../src/main/services/sale.service'
import type { SaleActor } from '../../src/main/services/sale.service'
import { SettingsService } from '../../src/main/services/settings.service'
import { UNCATEGORIZED_CATEGORY_ID } from '../../src/shared/products'
import type { ReceiptDTO, ReceiptFormat } from '../../src/shared/receipt'
import type { ReceiptExportInput } from '../../src/shared/schemas'
import type { Actor } from '../../src/main/services/actor'

const ADMIN: SaleActor = {
  id: 'u-admin',
  username: 'admin',
  fullName: 'Ana Admin',
  role: 'ADMIN',
}
const CASHIER: SaleActor = {
  id: 'u-cashier',
  username: 'cashier',
  fullName: 'Cara Cashier',
  role: 'CASHIER',
}
const OTHER_CASHIER: SaleActor = {
  id: 'u-cashier-2',
  username: 'cashier2',
  fullName: 'Nina Cashier',
  role: 'CASHIER',
}

const unusedTranscoder: ImageTranscoder = {
  transcode: () => Promise.reject(new Error('not used')),
}

interface RenderCall {
  dto: ReceiptDTO
  format: ReceiptFormat
  path: string
}

let db: DatabasePort
let sales: SaleService
let receiptNo: string
let saleId: string
let renderCalls: RenderCall[]
let chosenPath: string | null
let chooseCalls: number
let folderCalls: string[]
let logEntries: string[]

function insertUser(id: string, role: 'ADMIN' | 'MANAGER' | 'CASHIER'): void {
  db.prepare(
    `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
       must_change_password, is_active, failed_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'x', 0, 1, 0, 'now', 'now')`,
  ).run(id, id, id, id, role)
}

function seedSale(): void {
  const actor: Actor = { id: ADMIN.id, username: ADMIN.username }
  const settings = new SettingsService(db)
  const audit = new AuditService(db)
  const products = new ProductService(
    db,
    settings,
    audit,
    new ImageService(mkdtempSync(join(tmpdir(), 'pos-receipt-')), unusedTranscoder),
  )
  const product = products.create(
    {
      name: 'Iced Latte',
      sku: 'SKU-001',
      categoryId: UNCATEGORIZED_CATEGORY_ID,
      priceCentavos: 10_000,
      costCentavos: 4_000,
      initialStock: 5,
      lowStockThreshold: 1,
      trackInventory: true,
      isActive: true,
    },
    actor,
  )
  sales = new SaleService(db, settings, audit)
  const result = sales.finalize(
    {
      items: [{ productId: product.id, quantity: 1 }],
      discount: { type: 'NONE', value: 0 },
      expected: {
        subtotalCentavos: 10_000,
        discountCentavos: 0,
        taxCentavos: 1_200,
        totalCentavos: 11_200,
      },
      payment: { method: 'CASH', amountTenderedCentavos: 12_000 },
    },
    ADMIN,
  )
  saleId = result.saleId
  receiptNo = result.receiptNo
}

function buildService(): ReceiptExportService {
  const renderer: ReceiptRendererPort = {
    render: async (dto, format, path) => {
      renderCalls.push({ dto, format, path })
    },
  }
  const chooseSavePath: ChooseReceiptPath = async () => {
    chooseCalls += 1
    return chosenPath
  }
  const logger: Logger = {
    info: (message) => logEntries.push(`info:${message}`),
    warn: (message) => logEntries.push(`warn:${message}`),
    error: (message) => logEntries.push(`error:${message}`),
  }
  return new ReceiptExportService({
    sales,
    renderer,
    chooseSavePath,
    showItemInFolder: (path) => folderCalls.push(path),
    logger,
  })
}

function exportInput(overrides: Partial<ReceiptExportInput> = {}): ReceiptExportInput {
  return { saleId, format: 'pdf', ...overrides }
}

beforeEach(() => {
  renderCalls = []
  chosenPath = null
  chooseCalls = 0
  folderCalls = []
  logEntries = []
  db = openDatabase(':memory:')
  migrate(db)
  insertUser(ADMIN.id, 'ADMIN')
  insertUser(CASHIER.id, 'CASHIER')
  insertUser(OTHER_CASHIER.id, 'CASHIER')
  seedSale()
})

afterEach(() => {
  db.close()
})

describe('receipt export', () => {
  it('renders the exact stored projection to the chosen path', async () => {
    chosenPath = '/tmp/receipts/INV-20261214-0001.pdf'
    const service = buildService()

    const result = await service.export(exportInput(), ADMIN)

    expect(result).toEqual({ cancelled: false, path: chosenPath })
    expect(chooseCalls).toBe(1)
    expect(renderCalls).toHaveLength(1)
    expect(renderCalls[0]?.format).toBe('pdf')
    expect(renderCalls[0]?.path).toBe(chosenPath)
    expect(renderCalls[0]?.dto).toEqual(sales.get(saleId, ADMIN).receipt)
    expect(renderCalls[0]?.dto.receiptNo).toBe(receiptNo)
    expect(logEntries).toContain('info:receipt.exported')
  })

  it('appends the format extension when the chosen name lacks it', async () => {
    chosenPath = '/tmp/receipts/custom-name'
    const service = buildService()

    const result = await service.export(exportInput({ format: 'png' }), ADMIN)
    expect(result).toEqual({ cancelled: false, path: '/tmp/receipts/custom-name.png' })
    expect(renderCalls[0]?.path).toBe('/tmp/receipts/custom-name.png')
  })

  it('does not double an extension the operator already typed', async () => {
    chosenPath = '/tmp/receipts/INV-1.PNG'
    const service = buildService()
    const result = await service.export(exportInput({ format: 'png' }), ADMIN)
    expect(result).toEqual({ cancelled: false, path: '/tmp/receipts/INV-1.PNG' })
  })

  it('treats a cancelled dialog as a no-op without rendering', async () => {
    chosenPath = null
    const service = buildService()
    const result = await service.export(exportInput(), ADMIN)
    expect(result).toEqual({ cancelled: true })
    expect(renderCalls).toHaveLength(0)
  })

  it('checks permission before showing any dialog', async () => {
    const service = buildService()
    await expect(service.export(exportInput(), OTHER_CASHIER)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
    expect(chooseCalls).toBe(0)
    expect(renderCalls).toHaveLength(0)
  })

  it('converts a renderer failure into a friendly IO_ERROR and logs it', async () => {
    chosenPath = '/tmp/receipts/fail.pdf'
    const service = new ReceiptExportService({
      sales,
      renderer: {
        render: async () => {
          throw new Error('disk full at /secret/path')
        },
      },
      chooseSavePath: async () => chosenPath,
      showItemInFolder: () => {},
      logger: {
        info: () => {},
        warn: (message) => logEntries.push(`warn:${message}`),
        error: () => {},
      },
    })

    await expect(service.export(exportInput(), ADMIN)).rejects.toMatchObject({
      code: 'IO_ERROR',
      message: 'Could not save the file. Choose another location.',
    })
    expect(logEntries).toContain('warn:receipt.export_failed')
    // The failed path must not become an allowed "show in folder" target.
    expect(() => service.showInFolder('/tmp/receipts/fail.pdf')).toThrow()
  })
})

describe('receipt show in folder', () => {
  it('opens only a path this service exported', async () => {
    chosenPath = '/tmp/receipts/ok.pdf'
    const service = buildService()
    await service.export(exportInput(), ADMIN)

    expect(service.showInFolder('/tmp/receipts/ok.pdf')).toEqual({ ok: true })
    expect(folderCalls).toEqual(['/tmp/receipts/ok.pdf'])
  })

  it('refuses arbitrary renderer-supplied paths', () => {
    const service = buildService()
    expect(() => service.showInFolder('/etc/passwd')).toThrowError(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    )
    expect(folderCalls).toHaveLength(0)
  })
})
