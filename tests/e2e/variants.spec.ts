import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { completeSetup, launchApp, tempDbPath } from './helpers'

interface ReceiptExportPayload {
  items: Array<{ name: string; sku: string; unitPriceCentavos: number; quantity: number }>
}

async function resize(
  window: Page,
  app: ElectronApplication,
  width: number,
  height: number,
): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, size) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height)
    },
    { width, height },
  )
  await expect
    .poll(() => window.evaluate<number>('window.innerWidth'))
    .toBeGreaterThanOrEqual(width - 4)
  await expect
    .poll(() => window.evaluate<number>('window.innerHeight'))
    .toBeGreaterThanOrEqual(height - 4)
}

/** Locked three-column Sales layout (ui-design §6) at 1180×720. */
async function expectLockedColumns(window: Page): Promise<void> {
  const products = await window.getByRole('region', { name: 'Products' }).boundingBox()
  const cart = await window.getByRole('region', { name: 'Shopping cart' }).boundingBox()
  const payment = await window.getByRole('region', { name: 'Payment' }).boundingBox()
  const receipt = await window.getByRole('region', { name: 'Receipt preview' }).boundingBox()

  expect(products).not.toBeNull()
  expect(cart).not.toBeNull()
  expect(payment).not.toBeNull()
  expect(receipt).not.toBeNull()
  if (!products || !cart || !payment || !receipt) return

  expect(products.x).toBeLessThan(cart.x)
  expect(cart.x).toBeLessThan(receipt.x)
  expect(cart.width).toBeGreaterThanOrEqual(390)
  expect(cart.width).toBeLessThanOrEqual(394)
  expect(receipt.width).toBeGreaterThanOrEqual(358)
  expect(receipt.width).toBeLessThanOrEqual(362)
  expect(payment.x).toBeGreaterThanOrEqual(cart.x - 1)
  expect(payment.x).toBeLessThanOrEqual(cart.x + 1)
  expect(payment.width).toBeGreaterThanOrEqual(390)
  expect(payment.width).toBeLessThanOrEqual(394)
  expect(payment.y).toBeGreaterThanOrEqual(cart.y + cart.height)

  const overflow = await window.evaluate<number>(
    'document.documentElement.scrollWidth - window.innerWidth',
  )
  expect(overflow).toBeLessThanOrEqual(1)
}

async function createVariantGroup(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Products' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible()
  await window.getByRole('button', { name: 'New product group' }).click()

  const dialog = window.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'New product group' })).toBeVisible()
  await dialog.getByLabel('Group name').fill('Iced Latte')
  await dialog.getByLabel('Option axis').fill('Size')
  await dialog.getByLabel('Category').selectOption({ label: 'Uncategorized' })

  await dialog.getByLabel('Option value').nth(0).fill('Small')
  await dialog.getByLabel('SKU').nth(0).fill('COF-SM')
  await dialog.getByLabel('Price').nth(0).fill('100.00')
  await dialog.getByLabel('Cost').nth(0).fill('35.00')
  await dialog.getByLabel('Low-stock threshold').nth(0).fill('5')
  await dialog.getByLabel('Initial stock').nth(0).fill('20')

  await dialog.getByLabel('Option value').nth(1).fill('Large')
  await dialog.getByLabel('SKU').nth(1).fill('COF-LG')
  await dialog.getByLabel('Price').nth(1).fill('140.00')
  await dialog.getByLabel('Cost').nth(1).fill('45.00')
  await dialog.getByLabel('Low-stock threshold').nth(1).fill('5')
  await dialog.getByLabel('Initial stock').nth(1).fill('15')

  await dialog.getByRole('button', { name: 'Create group' }).click()
  await expect(window.getByText('Product group created').first()).toBeVisible()
  await expect(window.getByRole('dialog')).toHaveCount(0)
}

function readStock(dbPath: string, sku: string): number {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db
      .prepare('SELECT stock_qty, name, group_id, variant_label FROM products WHERE sku = ?')
      .get(sku) as
      | { stock_qty: number; name: string; group_id: string | null; variant_label: string | null }
      | undefined
    expect(row).toBeDefined()
    return Number(row?.stock_qty ?? 0)
  } finally {
    db.close()
  }
}

function readSaleItems(dbPath: string, receiptNo: string) {
  const db = new DatabaseSync(dbPath)
  try {
    return db
      .prepare(
        `SELECT product_name, sku, unit_price_centavos, quantity
           FROM sale_items
           JOIN sales ON sales.id = sale_items.sale_id
          WHERE sales.receipt_no = ?
          ORDER BY sale_items.position`,
      )
      .all(receiptNo) as Array<{
      product_name: string
      sku: string
      unit_price_centavos: number
      quantity: number
    }>
  } finally {
    db.close()
  }
}

function countVoidReturns(dbPath: string, sku: string): number {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(quantity_delta), 0) AS qty
           FROM inventory_movements
           JOIN products ON products.id = inventory_movements.product_id
          WHERE products.sku = ? AND inventory_movements.type = 'VOID_RETURN'`,
      )
      .get(sku) as { total: number; qty: number } | undefined
    return Number(row?.qty ?? 0)
  } finally {
    db.close()
  }
}

/**
 * M11 / AC-VAR-03, AC-VAR-04, AC-VAR-07, AC-VAR-11: create a two-size group,
 * sell both sizes in one sale, export both digital receipt formats, void the
 * sale and reconcile stock — with the locked 1180×720 layout and no POS network
 * traffic.
 */
test('sells two product variants, exports the receipt, voids and restores stock', async () => {
  test.setTimeout(180_000)
  const dbPath = tempDbPath()
  const receiptDir = join(dirname(dbPath), 'receipts')
  mkdirSync(receiptDir, { recursive: true })
  const { app, window } = await launchApp(dbPath, { POS_E2E_RECEIPT_DIR: receiptDir })

  const externalRequests: string[] = []
  window.on('request', (request) => {
    if (/^https?:/i.test(request.url())) externalRequests.push(request.url())
  })

  try {
    await completeSetup(window)
    await createVariantGroup(window)

    // Products list shows the group and its variant rows with individual SKUs.
    await expect(window.getByText('Iced Latte · Small · COF-SM')).toBeVisible()
    await expect(window.getByText('Iced Latte · Large · COF-LG')).toBeVisible()

    // Capture the DTO handed to the hidden export window on every receipt export.
    await app.evaluate(({ BrowserWindow }) => {
      const state = globalThis as unknown as { __receiptExportDtos?: string[] }
      state.__receiptExportDtos = []
      const original = BrowserWindow.prototype.loadFile
      BrowserWindow.prototype.loadFile = function (filePath, options) {
        if (String(filePath).endsWith('export.html') && options?.hash) {
          state.__receiptExportDtos?.push(options.hash)
        }
        return original.call(this, filePath, options)
      }
    })

    await window.getByRole('link', { name: 'Sales' }).click()
    await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()
    await resize(window, app, 1180, 720)
    await expectLockedColumns(window)

    const products = window.getByRole('region', { name: 'Products' })
    const cart = window.getByRole('region', { name: 'Shopping cart' })
    const receipt = window.getByRole('region', { name: 'Receipt preview' })

    // One card per variant in the locked grid, with one-click add and own price.
    await expect(products.getByText('Iced Latte · Small')).toBeVisible()
    await expect(products.getByText('Iced Latte · Large')).toBeVisible()
    await expect(products.getByRole('button', { name: 'Add Iced Latte (Small)' })).toBeVisible()
    await expect(products.getByRole('button', { name: 'Add Iced Latte (Large)' })).toBeVisible()

    await products.getByRole('button', { name: 'Add Iced Latte (Small)' }).click()
    await products.getByRole('button', { name: 'Add Iced Latte (Large)' }).click()
    await products.getByRole('button', { name: 'Add Iced Latte (Large)' }).click()
    await expect(cart.getByLabel('Quantity for Iced Latte (Small)')).toHaveValue('1')
    await expect(cart.getByLabel('Quantity for Iced Latte (Large)')).toHaveValue('2')
    // (1 × ₱100.00 + 2 × ₱140.00) + 12% VAT = ₱425.60.
    await expect(window.getByTestId('grand-total')).toHaveText('₱425.60')
    await expect(receipt.getByText('Iced Latte (Small)')).toBeVisible()
    await expect(receipt.getByText('Iced Latte (Large)')).toBeVisible()

    await window.getByLabel('Cash tendered').fill('500')
    await expect(window.getByTestId('cash-change')).toHaveText('₱74.40')
    await window.getByRole('button', { name: 'Complete Sale · ₱425.60' }).click()

    const saleDialog = window.getByRole('dialog')
    await expect(saleDialog.getByRole('heading', { name: 'Sale complete' })).toBeVisible()
    const receiptNo = (await saleDialog.getByTestId('sale-receipt-no').textContent())?.trim() ?? ''
    expect(receiptNo).toMatch(/^INV-\d{8}-\d{4}$/)
    await saleDialog.getByRole('button', { name: 'New Sale' }).click()
    await expect(window.getByRole('dialog')).toHaveCount(0)

    await expect(receipt.getByText('PAID')).toBeVisible()
    await expect(receipt.getByText('Iced Latte (Small)')).toBeVisible()
    await expect(receipt.getByText('Iced Latte (Large)')).toBeVisible()

    const pdfPath = join(receiptDir, `${receiptNo}.pdf`)
    const pngPath = join(receiptDir, `${receiptNo}.png`)

    await receipt.getByRole('button', { name: 'Save PDF' }).click()
    await expect(window.getByText(`Saved ${pdfPath}`)).toBeVisible()
    expect(readFileSync(pdfPath).subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(statSync(pdfPath).size).toBeGreaterThan(1_000)

    await receipt.getByRole('button', { name: 'Save PNG' }).click()
    await expect(window.getByText(`Saved ${pngPath}`)).toBeVisible()
    const png = readFileSync(pngPath)
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(png.readUInt32BE(16)).toBe(760)
    expect(statSync(pngPath).size).toBeGreaterThan(1_000)

    // Both exported documents rendered the stored receipt with both size labels.
    const dtos = await app.evaluate(() => {
      const state = globalThis as unknown as { __receiptExportDtos?: string[] }
      return state.__receiptExportDtos ?? []
    })
    expect(dtos).toHaveLength(2)
    for (const encoded of dtos) {
      const dto = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ReceiptExportPayload
      expect(dto.items.map((item) => item.name)).toEqual([
        'Iced Latte (Small)',
        'Iced Latte (Large)',
      ])
      expect(dto.items.map((item) => item.sku)).toEqual(['COF-SM', 'COF-LG'])
      expect(dto.items.map((item) => item.quantity)).toEqual([1, 2])
    }

    expect(readSaleItems(dbPath, receiptNo)).toEqual([
      { product_name: 'Iced Latte (Small)', sku: 'COF-SM', unit_price_centavos: 10_000, quantity: 1 },
      { product_name: 'Iced Latte (Large)', sku: 'COF-LG', unit_price_centavos: 14_000, quantity: 2 },
    ])
    expect(readStock(dbPath, 'COF-SM')).toBe(19)
    expect(readStock(dbPath, 'COF-LG')).toBe(13)

    // Void from History and confirm independent stock restoration.
    await window.getByRole('link', { name: 'History' }).click()
    await expect(window.getByText('Review completed sales, open a receipt, and void a sale when needed.')).toBeVisible()
    await window.getByTestId(`sale-row-${receiptNo}`).click()
    const historyDialog = window.getByRole('dialog', { name: receiptNo })
    await expect(historyDialog).toBeVisible()
    await historyDialog.getByRole('button', { name: 'Void sale' }).click()
    const voidDialog = window.getByRole('dialog', { name: 'Void sale' })
    await voidDialog.getByLabel('Reason').fill('Wrong sizes ordered')
    await voidDialog.getByLabel('Type VOID to confirm').fill('VOID')
    await voidDialog.getByRole('button', { name: 'Void sale' }).click()
    await expect(window.getByText('Sale voided. Stock restored.').first()).toBeVisible()

    expect(readStock(dbPath, 'COF-SM')).toBe(20)
    expect(readStock(dbPath, 'COF-LG')).toBe(15)
    expect(countVoidReturns(dbPath, 'COF-SM')).toBe(1)
    expect(countVoidReturns(dbPath, 'COF-LG')).toBe(2)
    await expect(historyDialog.getByText('VOIDED', { exact: true }).first()).toBeVisible()
    await historyDialog.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(historyDialog).not.toBeVisible()

    // Inventory shows one row per variant, not a group roll-up.
    await window.getByRole('link', { name: 'Inventory' }).click()
    await expect(window.getByText('Iced Latte (Small)', { exact: true }).first()).toBeVisible()
    await expect(window.getByText('Iced Latte (Large)', { exact: true }).first()).toBeVisible()

    // AC-VAR-11: no HTTP(S) POS/network request left the app.
    expect(externalRequests).toEqual([])
    await expectLockedColumns(await navigateBackToSales(window, app))
  } finally {
    await app.close()
  }
})

async function navigateBackToSales(window: Page, app: ElectronApplication): Promise<Page> {
  await window.getByRole('link', { name: 'Sales' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()
  await resize(window, app, 1180, 720)
  return window
}
