import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { completeSetup, launchApp, tempDbPath } from './helpers'

async function openProducts(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Products' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible()
}

async function createProduct(window: Page): Promise<void> {
  await window.getByRole('button', { name: 'New product', exact: true }).first().click()
  const form = window.getByRole('dialog')
  await expect(form.getByRole('heading', { name: 'New product', exact: true })).toBeVisible()
  await form.getByLabel('Name').fill('Iced Latte')
  await form.getByLabel('SKU').fill('COF-001')
  await form.getByLabel('Category').selectOption({ label: 'Uncategorized' })
  await form.getByLabel('Price').fill('100.00')
  await form.getByLabel('Cost').fill('45.00')
  await form.getByLabel('Low-stock threshold').fill('5')
  await form.getByLabel('Initial stock').fill('10')
  await form.getByRole('button', { name: 'Create product' }).click()
  await expect(window.getByText('Product created').first()).toBeVisible()
  await expect(window.getByRole('dialog')).toHaveCount(0)
}

async function completeCashSale(window: Page): Promise<string> {
  await window.getByRole('link', { name: 'Sales' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()

  const products = window.getByRole('region', { name: 'Products' })
  await products.getByRole('button', { name: 'Add Iced Latte' }).click()
  await window.getByLabel('Cash tendered').fill('200')
  await window.getByRole('button', { name: /Complete sale/i }).click()

  const dialog = window.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Sale complete' })).toBeVisible()
  const receiptNo = (await dialog.getByTestId('sale-receipt-no').textContent())?.trim() ?? ''
  expect(receiptNo).toMatch(/^INV-\d{8}-\d{4}$/)
  await dialog.getByRole('button', { name: 'New Sale' }).click()
  await expect(window.getByRole('dialog')).toHaveCount(0)
  return receiptNo
}

function readStock(dbPath: string, sku: string): number {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare('SELECT stock_qty FROM products WHERE sku = ?').get(sku) as
      | { stock_qty: number }
      | undefined
    return Number(row?.stock_qty ?? -1)
  } finally {
    db.close()
  }
}

function readSaleStatus(dbPath: string, receiptNo: string): string {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare('SELECT status FROM sales WHERE receipt_no = ?').get(receiptNo) as
      | { status: string }
      | undefined
    return row?.status ?? ''
  } finally {
    db.close()
  }
}

test('manager voids a completed sale from history and stock is restored', async () => {
  test.setTimeout(120_000)
  const dbPath = tempDbPath()
  const receiptDir = join(dirname(dbPath), 'receipts')
  mkdirSync(receiptDir, { recursive: true })
  const { app, window } = await launchApp(dbPath, { POS_E2E_RECEIPT_DIR: receiptDir })

  try {
    await completeSetup(window)
    await openProducts(window)
    await createProduct(window)

    const receiptNo = await completeCashSale(window)
    expect(readStock(dbPath, 'COF-001')).toBe(9)

    await window.getByRole('link', { name: 'History' }).click()
    await expect(window.getByText('Review completed sales, open a receipt, and void a sale when needed.')).toBeVisible()

    const row = window.getByTestId(`sale-row-${receiptNo}`)
    await expect(row).toBeVisible()
    await row.click()

    const dialog = window.getByRole('dialog', { name: receiptNo })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('PAID', { exact: true }).first()).toBeVisible()

    await dialog.getByRole('button', { name: 'Void sale' }).click()
    const voidDialog = window.getByRole('dialog', { name: 'Void sale' })
    await expect(voidDialog).toBeVisible()
    await voidDialog.getByLabel('Reason').fill('Customer changed mind')
    await voidDialog.getByLabel('Type VOID to confirm').fill('VOID')
    await voidDialog.getByRole('button', { name: 'Void sale' }).click()

    await expect(window.getByText('Sale voided. Stock restored.').first()).toBeVisible()
    await expect(voidDialog).not.toBeVisible()
    await expect(dialog.getByText('VOIDED', { exact: true }).first()).toBeVisible()
    await expect(dialog.getByText('Customer changed mind').first()).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Void sale' })).toHaveCount(0)

    // Stock restored and sale marked voided in the DB.
    expect(readStock(dbPath, 'COF-001')).toBe(10)
    expect(readSaleStatus(dbPath, receiptNo)).toBe('VOIDED')

    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    await expect(window.getByTestId(`sale-row-${receiptNo}`).getByText('VOIDED')).toBeVisible()
  } finally {
    await app.close()
  }
})
