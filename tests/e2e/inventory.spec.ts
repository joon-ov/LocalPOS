import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { completeSetup, launchApp, seedUser, signIn, tempDbPath } from './helpers'

const CASHIER = {
  fullName: 'Cara Cashier',
  username: 'cara',
  password: 'cashier-pass-123',
  role: 'CASHIER' as const,
}

async function expectDashboard(window: Page): Promise<void> {
  await expect(window.getByRole('heading', { level: 2, name: 'Dashboard' })).toBeVisible()
}

async function createTrackedProduct(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Products' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible()

  await window.getByRole('button', { name: 'New product', exact: true }).first().click()
  const form = window.getByRole('dialog')
  await expect(form.getByRole('heading', { name: 'New product', exact: true })).toBeVisible()

  await form.getByLabel('Name').fill('Iced Latte')
  await form.getByLabel('SKU').fill('COF-001')
  await form.getByLabel('Category').selectOption({ label: 'Uncategorized' })
  await form.getByLabel('Price').fill('120.00')
  await form.getByLabel('Cost').fill('45.00')
  await form.getByLabel('Low-stock threshold').fill('5')
  await form.getByLabel('Initial stock').fill('6')
  await form.getByRole('button', { name: 'Create product' }).click()

  await expect(window.getByText('Product created')).toBeVisible()
  await expect(window.getByRole('dialog')).toHaveCount(0)
}

async function openInventory(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Inventory' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Inventory' })).toBeVisible()
}

/**
 * M3 inventory management: read stock levels, add/remove/correct with a live
 * preview and a mandatory reason, audit the movement history and reconcile.
 */
test('adjusts stock levels, records history and reconciles the ledger', async () => {
  const dbPath = tempDbPath()
  const { app, window } = await launchApp(dbPath)

  try {
    await completeSetup(window)
    await expectDashboard(window)
    await createTrackedProduct(window)
    await openInventory(window)

    // --- Stock levels and summary ------------------------------------------
    const row = window.getByRole('row', { name: /Iced Latte/ })
    await expect(row).toBeVisible()
    await expect(row.getByText('COF-001')).toBeVisible()
    await expect(row.getByText('In stock')).toBeVisible()
    await expect(row.getByText('6', { exact: true })).toBeVisible()
    await expect(row.getByText('₱270.00')).toBeVisible()
    await expect(window.getByText('Stock value at cost')).toBeVisible()
    await expect(window.getByText('₱270.00').first()).toBeVisible()

    // --- Add stock: 6 → 30 --------------------------------------------------
    await row.getByRole('button', { name: 'Adjust' }).click()
    let dialog = window.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Adjust stock' })).toBeVisible()
    await expect(dialog.getByLabel('Adjustment type')).toHaveValue('ADJUSTMENT_IN')
    await dialog.getByLabel('Quantity').fill('24')
    await dialog.getByLabel('Reason').fill('Delivery from supplier, DR 1042')
    await expect(dialog.getByText('→')).toBeVisible()
    await dialog.getByRole('button', { name: 'Save adjustment' }).click()

    await expect(window.getByText('Stock updated: Iced Latte 6 → 30')).toBeVisible()
    await expect(window.getByRole('dialog')).toHaveCount(0)
    await expect(row.getByText('30', { exact: true })).toBeVisible()
    await expect(row.getByText('₱1,350.00')).toBeVisible()
    await expect(row.getByText('In stock')).toBeVisible()

    // --- Remove stock: 30 → 3, now LOW -------------------------------------
    await row.getByRole('button', { name: 'Adjust' }).click()
    dialog = window.getByRole('dialog')
    await expect(dialog.getByLabel('Adjustment type')).toHaveValue('ADJUSTMENT_IN')
    await dialog.getByLabel('Adjustment type').selectOption('ADJUSTMENT_OUT')
    await dialog.getByLabel('Quantity').fill('27')
    await dialog.getByLabel('Reason').fill('Damaged cups, spilled')
    await expect(dialog.getByText('→')).toBeVisible()
    await dialog.getByRole('button', { name: 'Save adjustment' }).click()

    await expect(window.getByText('Stock updated: Iced Latte 30 → 3')).toBeVisible()
    await expect(row.getByText('Low stock')).toBeVisible()
    await expect(row.getByText('3', { exact: true })).toBeVisible()

    // --- Correction: counted quantity 10 ----------------------------------
    await row.getByRole('button', { name: 'Adjust' }).click()
    dialog = window.getByRole('dialog')
    await dialog.getByLabel('Adjustment type').selectOption('CORRECTION')
    await dialog.getByLabel('Counted quantity').fill('10')
    await dialog.getByLabel('Reason').fill('Month-end physical count')
    await expect(dialog.getByText('→')).toBeVisible()
    await dialog.getByRole('button', { name: 'Save adjustment' }).click()

    await expect(window.getByText('Stock updated: Iced Latte 3 → 10')).toBeVisible()
    await expect(row.getByText('In stock')).toBeVisible()
    await expect(row.getByText('10', { exact: true })).toBeVisible()
    await expect(row.getByText('₱450.00')).toBeVisible()

    // --- Movement history ---------------------------------------------------
    await window.getByRole('tab', { name: 'Movement history' }).click()
    await expect(window.getByRole('row', { name: /Initial stock/ })).toBeVisible()
    await expect(window.getByRole('row', { name: /Stock in/ })).toBeVisible()
    await expect(window.getByRole('row', { name: /Stock out/ })).toBeVisible()
    await expect(window.getByRole('row', { name: /Correction/ })).toBeVisible()
    await expect(window.getByText('Delivery from supplier, DR 1042')).toBeVisible()
    await expect(window.getByText('Damaged cups, spilled')).toBeVisible()
    await expect(window.getByText('Month-end physical count')).toBeVisible()
    await expect(window.getByText('+24', { exact: true })).toBeVisible()
    await expect(window.getByText('−27', { exact: true })).toBeVisible()
    await expect(window.getByText('+7', { exact: true })).toBeVisible()
    await expect(window.getByText('Showing 1–4 of 4')).toBeVisible()

    // --- Reconcile (Admin only) --------------------------------------------
    await window.getByRole('button', { name: 'Reconcile ledger' }).click()
    const reconcile = window.getByRole('dialog')
    await expect(reconcile.getByRole('heading', { name: 'Reconcile stock ledger' })).toBeVisible()
    await expect(reconcile.getByText('All stock balances match the ledger.')).toBeVisible()
    await expect(reconcile.getByText('Checked 1 tracked product.')).toBeVisible()
    await reconcile.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(window.getByRole('dialog')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

/**
 * AC-INV-11: cashiers cannot access Inventory. There is no navigation entry and
 * a deep link falls back to the Sales landing route.
 */
test('cashiers have no Inventory navigation and cannot deep-link into it', async () => {
  const dbPath = tempDbPath()

  const setup = await launchApp(dbPath)
  try {
    await completeSetup(setup.window)
    await expectDashboard(setup.window)
  } finally {
    await setup.app.close()
  }

  seedUser(dbPath, CASHIER)

  const { app, window } = await launchApp(dbPath)
  try {
    await expect(window.getByText('Sign in to continue')).toBeVisible()
    await signIn(window, CASHIER.username, CASHIER.password)
    await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()

    const nav = window.getByRole('navigation', { name: 'Main navigation' })
    await expect(nav.getByRole('link', { name: 'Inventory' })).toHaveCount(0)
    await expect(nav.getByRole('link', { name: 'Sales' })).toBeVisible()

    await window.evaluate("window.location.hash = '#/inventory'")
    await expect.poll(() => window.evaluate<string>('window.location.hash')).toBe('#/sales')
    await expect(window.getByRole('heading', { level: 1, name: 'Inventory' })).toHaveCount(0)
    await expect(window.getByRole('button', { name: 'Reconcile ledger' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})
