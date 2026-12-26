import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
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
  await dialog.getByRole('button', { name: 'New Sale' }).click()
  await expect(window.getByRole('dialog')).toHaveCount(0)
  return receiptNo
}

function readGross(dbPath: string): number {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare(
      `SELECT COALESCE(SUM(total_centavos),0) AS gross FROM sales WHERE status='COMPLETED'`,
    ).get() as { gross: number }
    return Number(row.gross)
  } finally {
    db.close()
  }
}

test('dashboard shows today KPIs and reports export CSV for selected range', async () => {
  const dbPath = tempDbPath()
  const exportDir = join(tmpdir(), `pos-e2e-report-export-${Date.now()}`)
  mkdirSync(exportDir, { recursive: true })
  const { app, window } = await launchApp(dbPath, { POS_E2E_RECEIPT_DIR: exportDir })

  try {
    await completeSetup(window)
    await openProducts(window)
    await createProduct(window)
    const receiptNo = await completeCashSale(window)
    expect(receiptNo).toMatch(/^INV-/)
    const gross = readGross(dbPath)
    expect(gross).toBeGreaterThan(0)

    // Dashboard (admin lands on dashboard by default after setup)
    await window.getByRole('link', { name: 'Dashboard' }).click()
    await expect(window.getByRole('heading', { level: 2, name: 'Dashboard' })).toBeVisible()
    await expect(window.getByText('Gross Sales')).toBeVisible()
    await expect(window.getByRole('cell', { name: receiptNo })).toBeVisible()

    // Reports
    await window.getByRole('link', { name: 'Reports' }).click()
    await expect(window.getByRole('heading', { level: 2, name: 'Reports' })).toBeVisible()
    await expect(window.getByText('Sales excl. tax')).toBeVisible()
    await expect(window.getByText('Transactions').first()).toBeVisible()

    // Export summary CSV (uses POS_E2E_RECEIPT_DIR)
    await window.getByRole('button', { name: 'Export CSV' }).first().click()
    await expect(window.getByText(/CSV exported:/).first()).toBeVisible()

    const files = readdirSync(exportDir)
    expect(files.some((f) => f.startsWith('summary-') && f.endsWith('.csv'))).toBe(true)
  } finally {
    await app.close()
  }
})
