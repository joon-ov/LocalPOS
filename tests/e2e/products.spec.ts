import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { completeSetup, launchApp, seedUser, signIn, tempDbPath } from './helpers'

const CASHIER = {
  fullName: 'Cara Cashier',
  username: 'cara',
  password: 'cashier-pass-123',
  role: 'CASHIER' as const,
}

/** Absolute path to the fixture handed to the test-only image import hook. */
const FIXTURE_IMAGE = join(process.cwd(), 'tests', 'fixtures', 'sample.png')

async function expectDashboard(window: Page): Promise<void> {
  await expect(window.getByRole('heading', { level: 2, name: 'Dashboard' })).toBeVisible()
}

async function openProducts(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Products' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible()
}

/**
 * M2 product & category management: create a category, add a product with an
 * image, edit its price, archive and restore it. Uses the test-only image
 * fixture hook because Playwright cannot drive a native file dialog.
 */
test('manages categories and the full product lifecycle', async () => {
  const dbPath = tempDbPath()
  const { app, window } = await launchApp(dbPath, { POS_E2E_IMAGE_PATH: FIXTURE_IMAGE })

  try {
    await completeSetup(window)
    await expectDashboard(window)
    await openProducts(window)

    // --- Create a category through the Manage categories dialog --------------
    await window.getByRole('button', { name: 'Manage categories' }).click()
    const categoriesDialog = window.getByRole('dialog')
    await expect(
      categoriesDialog.getByRole('heading', { name: 'Manage categories' }),
    ).toBeVisible()

    await categoriesDialog.getByLabel('New category').fill('Coffee')
    await categoriesDialog.getByRole('button', { name: 'Add' }).click()
    await expect(window.getByText('Category created')).toBeVisible()
    await expect(categoriesDialog.getByText('Coffee', { exact: true })).toBeVisible()

    await categoriesDialog.getByRole('button', { name: 'Done' }).click()
    await expect(window.getByRole('dialog')).toHaveCount(0)

    // --- Create a product with an imported image ----------------------------
    await window.getByRole('button', { name: 'New product', exact: true }).first().click()
    const form = window.getByRole('dialog')
    await expect(form.getByRole('heading', { name: 'New product', exact: true })).toBeVisible()

    await form.getByLabel('Name').fill('Iced Latte')
    await form.getByLabel('SKU').fill('COF-001')
    await form.getByLabel('Category').selectOption({ label: 'Coffee' })
    await form.getByLabel('Price').fill('120.00')
    await form.getByLabel('Cost').fill('45.00')
    await form.getByLabel('Low-stock threshold').fill('5')
    await form.getByLabel('Initial stock').fill('20')

    await form.getByRole('button', { name: 'Choose image' }).click()
    // The hidden Chromium transcoder converts the fixture to WebP and the
    // preview loads through the privileged pos-image:// scheme.
    const preview = form.locator('img')
    await expect(preview).toBeVisible({ timeout: 20_000 })
    await expect(preview).toHaveAttribute('src', /^pos-image:\/\/thumb\//)
    await expect(form.getByRole('button', { name: 'Replace image' })).toBeVisible()

    await form.getByRole('button', { name: 'Create product' }).click()
    await expect(window.getByText('Product created')).toBeVisible()
    await expect(window.getByRole('dialog')).toHaveCount(0)

    const row = window.getByRole('row', { name: /Iced Latte/ })
    await expect(row).toBeVisible()
    await expect(row.getByText('COF-001')).toBeVisible()
    await expect(row.getByText('Coffee', { exact: true })).toBeVisible()
    await expect(row.getByText('₱120.00')).toBeVisible()
    await expect(row.getByText('In stock')).toBeVisible()
    await expect(row.locator('img')).toHaveAttribute('src', /^pos-image:\/\/thumb\//)

    // --- Edit the price only ------------------------------------------------
    await window.getByRole('button', { name: 'Edit Iced Latte' }).click()
    const editForm = window.getByRole('dialog')
    await expect(editForm.getByRole('heading', { name: 'Edit product', exact: true })).toBeVisible()
    await expect(editForm.getByLabel('Name')).toHaveValue('Iced Latte')
    await editForm.getByLabel('Price').fill('130.00')
    await editForm.getByRole('button', { name: 'Save changes' }).click()

    await expect(window.getByText('Product updated')).toBeVisible()
    await expect(window.getByRole('dialog')).toHaveCount(0)
    await expect(row.getByText('₱130.00')).toBeVisible()

    // --- Archive: hidden from Active, visible under Archived ----------------
    await window.getByRole('button', { name: 'Archive Iced Latte' }).click()
    const archiveDialog = window.getByRole('dialog')
    await expect(archiveDialog.getByRole('heading', { name: 'Archive product?' })).toBeVisible()
    await archiveDialog.getByRole('button', { name: 'Archive', exact: true }).click()

    await expect(window.getByText('Product archived')).toBeVisible()
    await expect(row).toHaveCount(0)

    await window.getByLabel('Status').selectOption('archived')
    await expect(row).toBeVisible()
    await expect(row.getByText('Archived', { exact: true })).toBeVisible()

    // --- Restore: back under Active -----------------------------------------
    await window.getByRole('button', { name: 'Restore Iced Latte' }).click()
    const restoreDialog = window.getByRole('dialog')
    await expect(restoreDialog.getByRole('heading', { name: 'Restore product?' })).toBeVisible()
    await restoreDialog.getByRole('button', { name: 'Restore', exact: true }).click()

    await expect(window.getByText('Product restored')).toBeVisible()
    await expect(row).toHaveCount(0)

    await window.getByLabel('Status').selectOption('active')
    await expect(row).toBeVisible()
    await expect(row.getByText('Active', { exact: true })).toBeVisible()

    // --- A missing image file falls back to initials, never a broken row ----
    rmSync(join(dirname(dbPath), 'user-data', 'images', 'products'), {
      recursive: true,
      force: true,
    })
    await window.reload()
    await expect(window.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible()
    await expect(row).toBeVisible()
    await expect(row.getByText('IL', { exact: true })).toBeVisible()
    await expect(row.locator('img')).toHaveCount(0)
  } finally {
    await app.close()
  }
})

/**
 * AC-PROD-10: cashiers cannot reach product management. There is no Products
 * navigation entry and a deep link falls back to the landing route.
 */
test('cashiers have no Products navigation and cannot deep-link into it', async () => {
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
    await expect(nav.getByRole('link', { name: 'Products' })).toHaveCount(0)
    await expect(nav.getByRole('link', { name: 'Sales' })).toBeVisible()

    await window.evaluate("window.location.hash = '#/products'")
    await expect.poll(() => window.evaluate<string>('window.location.hash')).toBe('#/sales')
    await expect(window.getByRole('heading', { level: 1, name: 'Products' })).toHaveCount(0)
    await expect(window.getByRole('button', { name: 'New product', exact: true })).toHaveCount(0)
  } finally {
    await app.close()
  }
})
