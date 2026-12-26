import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { completeSetup, launchApp, tempDbPath } from './helpers'

async function expectDashboard(window: Page): Promise<void> {
  await expect(window.getByRole('heading', { level: 2, name: 'Dashboard' })).toBeVisible()
}

async function openUsers(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Users' }).click()
  await expect(window.getByRole('heading', { level: 2, name: 'User Management' })).toBeVisible()
}

async function openSettings(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Settings' }).click()
  await expect(window.getByRole('heading', { level: 2, name: 'System Settings' })).toBeVisible()
}

async function openProducts(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Products' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible()
}

async function openSales(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Sales' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()
}

async function openHistory(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'History' }).click()
  await expect(window.getByRole('heading', { level: 2, name: 'Sales History' })).toBeVisible()
}

test('admin manages users (create/reset/deactivate/activate) with guards', async () => {
  const dbPath = tempDbPath()
  const { app, window } = await launchApp(dbPath)

  try {
    await completeSetup(window)
    await expectDashboard(window)
    await openUsers(window)

    await window.getByRole('button', { name: 'New user' }).click()
    const create = window.getByRole('dialog', { name: 'Create user' })
    await create.getByLabel('Full name').fill('Cara Cashier')
    await create.getByLabel('Username').fill('cara')
    await create.getByLabel('Role').selectOption('CASHIER')
    await create.getByRole('button', { name: 'Create user' }).click()
    await expect(window.getByText('User created.')).toBeVisible()
    const row = window.getByRole('row', { name: /Cara Cashier/ })
    await expect(row).toBeVisible()
    await expect(row).toContainText('cara')
    await expect(row).toContainText('Cashier')

    await row.getByRole('button', { name: 'Reset password' }).click()
    const reset = window.getByRole('dialog', { name: 'Reset password' })
    await reset.getByLabel('New temporary password').fill('TempPass123!')
    await reset.getByLabel('Confirm password').fill('TempPass123!')
    await reset.getByRole('button', { name: 'Reset password' }).click()
    await expect(window.getByText(/Password reset for cara/)).toBeVisible()

    const row2 = window.getByRole('row', { name: /Cara Cashier/ })
    await row2.getByRole('button', { name: 'Deactivate' }).click()
    const confirm = window.getByRole('dialog', { name: 'Deactivate user' })
    await confirm.getByRole('button', { name: 'Deactivate' }).click()
    await expect(window.getByText('User deactivated.')).toBeVisible()
    await expect(window.getByRole('row', { name: /Cara Cashier/ })).toContainText('Inactive')

    const inactiveRow = window.getByRole('row', { name: /Cara Cashier/ })
    await inactiveRow.getByRole('button', { name: 'Activate' }).click()
    const activateConfirm = window.getByRole('dialog', { name: 'Activate user' })
    await activateConfirm.getByRole('button', { name: 'Activate' }).click()
    await expect(window.getByText('User activated.')).toBeVisible()
    await expect(window.getByRole('row', { name: /Cara Cashier/ })).toContainText('Active')

    const selfRow = window.getByRole('row', { name: /Ana Admin/ })
    await expect(selfRow.getByRole('button', { name: 'Deactivate' })).toBeDisabled()
  } finally {
    await app.close()
  }
})

test('settings tax change applies to new sales only', async () => {
  const dbPath = tempDbPath()
  const { app, window } = await launchApp(dbPath)

  try {
    await completeSetup(window)
    await expectDashboard(window)

    await openSettings(window)
    await window.getByLabel('Tax enabled').selectOption('yes')
    await window.getByLabel('Tax rate (%)').fill('10')
    await window.getByLabel('Tax mode').selectOption('exclusive')
    await window.getByRole('button', { name: 'Save settings' }).click()
    await expect(window.getByText('Settings saved.').first()).toBeVisible()

    await openProducts(window)
    await window.getByRole('button', { name: 'Manage categories' }).click()
    const catDialog = window.getByRole('dialog')
    await catDialog.getByLabel('New category').fill('Drinks')
    await catDialog.getByRole('button', { name: 'Add' }).click()
    await expect(window.getByText('Category created')).toBeVisible()
    await catDialog.getByRole('button', { name: 'Done' }).click()

    await window.getByRole('button', { name: 'New product', exact: true }).first().click()
    const form = window.getByRole('dialog', { name: 'New product', exact: true })
    await form.getByLabel('Name').fill('Iced Tea')
    await form.getByLabel('SKU').fill('DRK-001')
    await form.getByLabel('Category').selectOption({ label: 'Drinks' })
    await form.getByLabel('Price').fill('100.00')
    await form.getByLabel('Initial stock').fill('20')
    await form.getByRole('button', { name: 'Create product' }).click()
    await expect(window.getByText('Product created')).toBeVisible()

    await openSales(window)
    await window.getByRole('button', { name: /Iced Tea/ }).click()
    await expect(window.getByText('VAT (10%)').first()).toBeVisible()
    await window.getByRole('button', { name: 'Cash', exact: true }).click()
    await window.getByLabel('Cash tendered').fill('110')
    await window.getByRole('button', { name: /Complete Sale/ }).click()
    const success = window.getByRole('dialog', { name: 'Sale complete' })
    await expect(success).toBeVisible()
    await success.getByRole('button', { name: 'Close', exact: true }).click()

    await openSettings(window)
    await window.getByLabel('Tax rate (%)').fill('15')
    await window.getByRole('button', { name: 'Save settings' }).click()
    await expect(window.getByText('Settings saved.').first()).toBeVisible()

    await openSales(window)
    await window.getByRole('button', { name: /Iced Tea/ }).click()
    await expect(window.getByText('VAT (15%)').first()).toBeVisible()
    await window.getByRole('button', { name: 'Clear' }).click()
    await window.getByRole('dialog', { name: 'Clear this order?' }).getByRole('button', { name: 'Clear order' }).click()

    await openHistory(window)
    await window.getByRole('row', { name: /INV-/ }).first().click()
    const receipt = window.getByRole('dialog')
    await expect(receipt.getByText('VAT (10%)')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('backup creates files and restore brings back previous data', async () => {
  const dbPath = tempDbPath()
  const backupDir = join(dbPath, '..', 'backups-e2e')
  mkdirSync(backupDir, { recursive: true })
  const { app, window } = await launchApp(dbPath, {
    POS_E2E_RECEIPT_DIR: backupDir,
    POS_E2E_NO_RELAUNCH: '1',
    POS_E2E_RESTORE_DIR: 'LATEST_IN_RECEIPT_DIR',
  })

  try {
    await completeSetup(window)
    await expectDashboard(window)

    // Create backup of initial state
    await openSettings(window)
    await window.getByLabel('Store name').fill('Original Store')
    await window.getByRole('button', { name: 'Save settings' }).click()
    await expect(window.getByText('Settings saved.').first()).toBeVisible()

    await window.getByRole('button', { name: 'Create backup' }).click()
    await expect(window.getByText(/Backup created:/)).toBeVisible()

    const backups = readdirSync(backupDir).filter((n) => n.startsWith('backup-'))
    expect(backups.length).toBeGreaterThan(0)
    const backupPath = join(backupDir, backups[backups.length - 1]!)
    expect(existsSync(join(backupPath, 'manifest.json'))).toBe(true)
    expect(existsSync(join(backupPath, 'pos.sqlite'))).toBe(true)
    const manifest = JSON.parse(readFileSync(join(backupPath, 'manifest.json'), 'utf8'))
    expect(typeof manifest.dbSha256).toBe('string')
    expect(manifest.dbSha256.length).toBe(64)

    // Mutate state after backup
    await window.getByLabel('Store name').fill('Changed Store')
    await window.getByRole('button', { name: 'Save settings' }).click()
    await expect(window.getByText('Settings saved.').first()).toBeVisible()

    // Restore (picks latest backup in POS_E2E_RECEIPT_DIR; relaunch suppressed)
    await window.getByRole('button', { name: 'Restore backup' }).click()
    const confirm = window.getByRole('dialog', { name: 'Restore backup' })
    await confirm.getByRole('button', { name: 'Continue' }).click()
    const confirmWord = window.getByRole('dialog', { name: 'Confirm restore' })
    await confirmWord.getByLabel('Confirmation').fill('RESTORE')
    await confirmWord.getByRole('button', { name: 'Choose backup folder' }).click()
    await expect(window.getByText(/Backup restored\. Restarting/)).toBeVisible()
  } finally {
    await app.close()
  }

  // Relaunch and confirm restored data
  const { app: app2, window: window2 } = await launchApp(dbPath)
  try {
    // should require login because DB was restored (same admin exists) but session is not persisted across restart
    await window2.getByLabel('Username').fill('admin')
    await window2.getByLabel('Password', { exact: true }).fill('test-password-123')
    await window2.getByRole('button', { name: 'Sign in' }).click()
    await expectDashboard(window2)

    await openSettings(window2)
    await expect(window2.getByLabel('Store name')).toHaveValue('Original Store')
  } finally {
    await app2.close()
  }
})

function storedLogoPath(dbPath: string): string {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'store.logoPath'").get() as
      | { value: string }
      | undefined
    return row?.value ?? ''
  } finally {
    db.close()
  }
}

test('admin uploads, displays, persists and removes a store logo', async () => {
  const dbPath = tempDbPath()
  const userData = join(dirname(dbPath), 'user-data')
  const brandingDir = join(userData, 'images', 'branding')
  const logoFile = join(brandingDir, 'logo.webp')
  const fixture = resolve(__dirname, '../fixtures/sample.png')
  const invalid = join(dirname(dbPath), 'fake.png')
  writeFileSync(invalid, '<svg onload="alert(1)"></svg>')

  const { app, window } = await launchApp(dbPath, { POS_E2E_LOGO_PATH: fixture })
  try {
    await completeSetup(window)
    await expectDashboard(window)
    // Default POS mark appears in the app header before any upload.
    await expect(window.getByRole('img', { name: 'Default POS logo' })).toHaveCount(1)

    await openSettings(window)
    await expect(window.getByRole('img', { name: 'Default POS logo' })).toHaveCount(2)

    await window.getByRole('button', { name: 'Upload logo' }).click()
    await expect(window.getByText('Logo imported. Save settings to apply it.')).toBeVisible()
    // Preview shows the uploaded image before settings are saved.
    await expect(window.locator('img[src="pos-image://branding/logo.webp"]').first()).toBeVisible()

    await window.getByRole('button', { name: 'Save settings' }).click()
    await expect(window.getByText('Settings saved.').first()).toBeVisible()

    expect(storedLogoPath(dbPath)).toBe('images/branding/logo.webp')
    const bytes = readFileSync(logoFile)
    expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF')
    expect(bytes.subarray(8, 12).toString('ascii')).toBe('WEBP')
    // App header + Settings preview both show the uploaded logo.
    await expect(window.locator('img[src="pos-image://branding/logo.webp"]')).toHaveCount(2)
    await expect(window.getByRole('img', { name: 'Default POS logo' })).toHaveCount(0)

    // Receipt header (draft preview) shows the same logo.
    await openSales(window)
    await expect(
      window
        .getByRole('region', { name: 'Receipt preview' })
        .locator('img[src="pos-image://branding/logo.webp"]'),
    ).toBeVisible()
  } finally {
    await app.close()
  }

  // Persisted across restarts, and invalid files are rejected by content.
  const { app: app2, window: window2 } = await launchApp(dbPath, { POS_E2E_LOGO_PATH: invalid })
  try {
    await window2.getByLabel('Username').fill('admin')
    await window2.getByLabel('Password', { exact: true }).fill('test-password-123')
    await window2.getByRole('button', { name: 'Sign in' }).click()
    await expectDashboard(window2)
    await expect(window2.locator('img[src="pos-image://branding/logo.webp"]')).toHaveCount(1)

    await openSettings(window2)
    await expect(window2.locator('img[src="pos-image://branding/logo.webp"]')).toHaveCount(2)

    await window2.getByRole('button', { name: 'Upload logo' }).click()
    await expect(window2.getByText('Use a PNG, JPG or WebP under 2 MB.')).toBeVisible()
    expect(storedLogoPath(dbPath)).toBe('images/branding/logo.webp')

    await window2.getByRole('button', { name: 'Remove' }).click()
    // Preview reverts immediately; the header follows once settings are saved.
    await expect(window2.getByRole('img', { name: 'Default POS logo' })).toHaveCount(1)
    await expect(window2.locator('img[src="pos-image://branding/logo.webp"]')).toHaveCount(1)
    await window2.getByRole('button', { name: 'Save settings' }).click()
    await expect(window2.getByText('Settings saved.').first()).toBeVisible()
    expect(storedLogoPath(dbPath)).toBe('')
    expect(existsSync(logoFile)).toBe(false)
    await expect(window2.getByRole('img', { name: 'Default POS logo' })).toHaveCount(2)
    await expect(window2.locator('img[src="pos-image://branding/logo.webp"]')).toHaveCount(0)

    // Default mark also restored in the receipt header.
    await openSales(window2)
    await expect(
      window2
        .getByRole('region', { name: 'Receipt preview' })
        .getByRole('img', { name: 'Default POS logo' }),
    ).toBeVisible()
  } finally {
    await app2.close()
  }
})
