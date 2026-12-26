import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { completeSetup, launchApp, seedUser, signIn, tempDbPath } from './helpers'

const CASHIER = {
  fullName: 'Cara Cashier',
  username: 'cara',
  password: 'cashier-pass-123',
  role: 'CASHIER' as const,
}

interface ProductSeed {
  name: string
  sku: string
  price: string
  cost: string
  stock: string
}

async function openProducts(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Products' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible()
}

async function createProduct(window: Page, product: ProductSeed): Promise<void> {
  await window.getByRole('button', { name: 'New product', exact: true }).first().click()
  const form = window.getByRole('dialog')
  await expect(form.getByRole('heading', { name: 'New product', exact: true })).toBeVisible()

  await form.getByLabel('Name').fill(product.name)
  await form.getByLabel('SKU').fill(product.sku)
  await form.getByLabel('Category').selectOption({ label: 'Uncategorized' })
  await form.getByLabel('Price').fill(product.price)
  await form.getByLabel('Cost').fill(product.cost)
  await form.getByLabel('Low-stock threshold').fill('5')
  await form.getByLabel('Initial stock').fill(product.stock)
  await form.getByRole('button', { name: 'Create product' }).click()

  await expect(window.getByText('Product created').first()).toBeVisible()
  await expect(window.getByRole('dialog')).toHaveCount(0)
}

async function openSales(window: Page): Promise<void> {
  await window.getByRole('link', { name: 'Sales' }).click()
  await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()
}

async function resize(
  window: Page,
  app: ElectronApplication,
  width: number,
  height: number,
  exactHeight = false,
): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, size) => {
      const win = BrowserWindow.getAllWindows()[0]
      // Content size, so the CSS viewport matches the spec exactly (AC-SALES-21).
      win?.setContentSize(size.width, size.height)
    },
    { width, height },
  )
  await expect
    .poll(() => window.evaluate<number>('window.innerWidth'))
    .toBeGreaterThanOrEqual(width - 4)
  // A physical display can clamp a 1080 px content height; the 720 px minimum
  // is the size the spec makes mandatory, so only that one asserts height.
  if (exactHeight) {
    await expect
      .poll(() => window.evaluate<number>('window.innerHeight'))
      .toBeGreaterThanOrEqual(height - 4)
  }
}

/** Counts persisted sales after the app has closed (AC-SALES-15). */
function saleCountAt(dbPath: string): number {
  const db = new DatabaseSync(dbPath)
  try {
    const row = db.prepare('SELECT COUNT(*) AS total FROM sales').get() as
      | { total: number }
      | undefined
    return Number(row?.total ?? 0)
  } finally {
    db.close()
  }
}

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

  // Locked order: LEFT products · CENTER cart · RIGHT receipt (ui-design §6).
  expect(products.x).toBeLessThan(cart.x)
  expect(cart.x).toBeLessThan(receipt.x)

  // Center is 392 px and receipt is 360 px at every supported width.
  expect(cart.width).toBeGreaterThanOrEqual(390)
  expect(cart.width).toBeLessThanOrEqual(394)
  expect(receipt.width).toBeGreaterThanOrEqual(358)
  expect(receipt.width).toBeLessThanOrEqual(362)
  expect(products.width).toBeGreaterThan(0)

  // Payment sits below the cart inside the center column (FR-SALES-02).
  expect(payment.x).toBeGreaterThanOrEqual(cart.x - 1)
  expect(payment.x).toBeLessThanOrEqual(cart.x + 1)
  expect(payment.width).toBeGreaterThanOrEqual(390)
  expect(payment.width).toBeLessThanOrEqual(394)
  expect(payment.y).toBeGreaterThanOrEqual(cart.y + cart.height)

  // No horizontal page scrolling at either supported size.
  const overflow = await window.evaluate<number>(
    'document.documentElement.scrollWidth - window.innerWidth',
  )
  expect(overflow).toBeLessThanOrEqual(1)
}

/**
 * M4 sales core: the locked three-column POS, live totals, manual cash payment,
 * an immutable receipt and the cashier discount cap.
 */
test('completes a cash sale end-to-end with a live receipt', async () => {
  const dbPath = tempDbPath()
  const { app, window } = await launchApp(dbPath)

  try {
    await completeSetup(window)
    await openProducts(window)
    await createProduct(window, {
      name: 'Iced Latte',
      sku: 'COF-001',
      price: '120.00',
      cost: '45.00',
      stock: '10',
    })
    await createProduct(window, {
      name: 'Cake',
      sku: 'SNK-001',
      price: '50.00',
      cost: '20.00',
      stock: '5',
    })
    await openSales(window)

    const products = window.getByRole('region', { name: 'Products' })
    const cart = window.getByRole('region', { name: 'Shopping cart' })
    const receipt = window.getByRole('region', { name: 'Receipt preview' })
    const complete = window.getByRole('button', { name: /^Complete Sale/ })
    await expect(products.getByRole('button', { name: 'Add Iced Latte' })).toBeVisible()
    await expect(cart.getByText('Cart is empty')).toBeVisible()
    await expect(receipt.getByText('DRAFT')).toBeVisible()
    // No sale without a line (AC-SALES-20).
    await expect(complete).toBeDisabled()

    // Keyboard: F2 focuses search, F4 focuses the payment amount (FR-SALES-38).
    await window.keyboard.press('F2')
    await expect(products.getByLabel('Search products')).toBeFocused()
    await window.keyboard.press('F4')
    await expect(window.getByLabel('Cash tendered')).toBeFocused()

    // --- Locked layout at the supported minimum and a large size ------------
    await resize(window, app, 1180, 720, true)
    await expectLockedColumns(window)
    await resize(window, app, 1920, 1080)
    await expectLockedColumns(window)
    await resize(window, app, 1440, 900)

    // --- Build the order ----------------------------------------------------
    // Enter in search adds the first visible result (FR-SALES-38).
    await products.getByLabel('Search products').fill('cake')
    await products.getByLabel('Search products').press('Enter')
    await expect(cart.getByLabel('Quantity for Cake')).toHaveValue('1')

    // Trash removes at once; the 5 s Undo restores the line (AC-SALES-04).
    await cart.getByRole('button', { name: 'Remove Cake' }).click()
    await expect(cart.getByText('Cart is empty')).toBeVisible()
    await expect(window.getByText('Removed Cake.')).toBeVisible()
    await window.getByRole('button', { name: 'Undo' }).click()
    await expect(cart.getByLabel('Quantity for Cake')).toHaveValue('1')

    await products.getByLabel('Clear search').click()
    await products.getByRole('button', { name: 'Add Iced Latte' }).click()
    await products.getByRole('button', { name: 'Add Iced Latte' }).click()

    // The stepper increments and decrements a line (FR-SALES-12/13).
    await cart.getByRole('button', { name: 'Increase quantity of Cake' }).click()
    await expect(cart.getByLabel('Quantity for Cake')).toHaveValue('2')
    await cart.getByRole('button', { name: 'Decrease quantity of Cake' }).click()
    await expect(cart.getByLabel('Quantity for Cake')).toHaveValue('1')

    // Typed quantities update every total immediately (AC-SALES-05).
    await cart.getByLabel('Quantity for Iced Latte').fill('3')
    await cart.getByLabel('Quantity for Iced Latte').press('Enter')
    // 3 × ₱120.00 + 1 × ₱50.00 = ₱410.00; 12% VAT = ₱49.20; total ₱459.20.
    await expect(window.getByTestId('grand-total')).toHaveText('₱459.20')
    await cart.getByLabel('Quantity for Iced Latte').fill('2')
    await cart.getByLabel('Quantity for Iced Latte').press('Enter')

    await expect(cart.getByText('Iced Latte')).toBeVisible()
    await expect(cart.getByText('Cake')).toBeVisible()
    await expect(cart.getByLabel('Quantity for Iced Latte')).toHaveValue('2')
    // 2 × ₱120.00 + 1 × ₱50.00 = ₱290.00; 12% VAT = ₱34.80; total ₱324.80.
    await expect(window.getByTestId('grand-total')).toHaveText('₱324.80')
    await expect(cart.getByText('VAT (12%)')).toBeVisible()
    await expect(receipt.getByText('PAID')).toHaveCount(0)

    // Leaving Sales with items requires confirmation (FR-SALES-18).
    await window.getByRole('link', { name: 'Products' }).click()
    const leaveDialog = window.getByRole('dialog')
    await expect(leaveDialog.getByRole('heading', { name: 'Unfinished order' })).toBeVisible()
    await expect(
      leaveDialog.getByText('You have an unfinished order. Leaving will clear it.'),
    ).toBeVisible()
    await leaveDialog.getByRole('button', { name: 'Stay on Sales' }).click()
    await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()
    await expect(cart.getByLabel('Quantity for Iced Latte')).toHaveValue('2')

    // Search filters the grid by name or SKU.
    await products.getByLabel('Search products').fill('cake')
    await expect(products.getByRole('button', { name: 'Add Cake' })).toBeVisible()
    await expect(products.getByRole('button', { name: 'Add Iced Latte' })).toHaveCount(0)
    await products.getByLabel('Clear search').click()
    await expect(products.getByRole('button', { name: 'Add Iced Latte' })).toBeVisible()

    // --- Manual cash payment ------------------------------------------------
    await window.getByLabel('Cash tendered').fill('324.80')
    await expect(window.getByTestId('cash-change')).toHaveText('₱0.00')
    await window.getByRole('button', { name: '+₱100' }).click()
    await expect(window.getByLabel('Cash tendered')).toHaveValue('400.00')
    await expect(window.getByTestId('cash-change')).toHaveText('₱75.20')

    // Double-clicking Complete Sale still creates one sale (AC-SALES-15).
    await window.getByRole('button', { name: 'Complete Sale · ₱324.80' }).dblclick()

    // --- Success dialog and immutable receipt -------------------------------
    const dialog = window.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Sale complete' })).toBeVisible()
    await expect(dialog.getByTestId('sale-receipt-no')).toHaveText(/^INV-\d{8}-0001$/)
    await expect(dialog.getByTestId('sale-total')).toHaveText('₱324.80')
    await expect(dialog.getByTestId('sale-change')).toHaveText('₱75.20')
    await expect(dialog.getByText('Cash')).toBeVisible()

    await expect(receipt.getByText('PAID')).toBeVisible()
    await expect(receipt.getByText(/^INV-\d{8}-0001$/)).toBeVisible()
    await expect(receipt.getByText('₱75.20')).toBeVisible()

    // The cart is cleared and the receipt stays visible until the next sale (OQ-15).
    await dialog.getByRole('button', { name: 'New Sale' }).click()
    await expect(window.getByRole('dialog')).toHaveCount(0)
    await expect(cart.getByText('Cart is empty')).toBeVisible()
    await expect(window.getByTestId('grand-total')).toHaveText('₱0.00')
    await expect(receipt.getByText('PAID')).toBeVisible()
  } finally {
    await app.close()
  }

  expect(saleCountAt(dbPath)).toBe(1)
})

/**
 * FR-SALES-20 – FR-SALES-23: a cashier cannot discount above
 * `pos.maxCashierDiscountPercent` (default 10%); the sale still completes at
 * or below the cap.
 */
test('enforces the cashier discount cap and applies an allowed discount', async () => {
  const dbPath = tempDbPath()

  const setup = await launchApp(dbPath)
  try {
    await completeSetup(setup.window)
    await openProducts(setup.window)
    await createProduct(setup.window, {
      name: 'Iced Latte',
      sku: 'COF-001',
      price: '100.00',
      cost: '45.00',
      stock: '10',
    })
  } finally {
    await setup.app.close()
  }

  seedUser(dbPath, CASHIER)

  const { app, window } = await launchApp(dbPath)
  try {
    await expect(window.getByText('Sign in to continue')).toBeVisible()
    await signIn(window, CASHIER.username, CASHIER.password)
    await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()

    await window.getByRole('button', { name: 'Add Iced Latte' }).click()
    // ₱100.00 + 12% VAT = ₱112.00.
    await expect(window.getByTestId('grand-total')).toHaveText('₱112.00')
    await expect(window.getByText('Cashier limit: 10%')).toBeVisible()

    await window.getByRole('button', { name: 'Add discount' }).click()
    let dialog = window.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Add discount' })).toBeVisible()
    await expect(dialog.getByText('Cashier limit: 10% of the subtotal.')).toBeVisible()

    // Esc closes the top dialog (FR-SALES-38).
    await window.keyboard.press('Escape')
    await expect(window.getByRole('dialog')).toHaveCount(0)
    await window.getByRole('button', { name: 'Add discount' }).click()
    dialog = window.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Add discount' })).toBeVisible()

    // 15% of ₱100.00 is above the cashier cap.
    await dialog.getByLabel('Discount percent').fill('15')
    await expect(dialog.getByText('Discounts above 10% need a manager.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Apply discount' }).click()
    await expect(dialog).toBeVisible()

    // 5% is allowed: ₱100.00 − ₱5.00 = ₱95.00; 12% VAT = ₱11.40; total ₱106.40.
    await dialog.getByLabel('Discount percent').fill('5')
    await expect(dialog.getByText('Discounts above 10% need a manager.')).toHaveCount(0)
    await expect(dialog.getByText('₱106.40')).toBeVisible()
    await dialog.getByRole('button', { name: 'Apply discount' }).click()
    await expect(window.getByRole('dialog')).toHaveCount(0)

    const cart = window.getByRole('region', { name: 'Shopping cart' })
    await expect(cart.getByText('Discount (5%)')).toBeVisible()
    await expect(window.getByTestId('grand-total')).toHaveText('₱106.40')

    // The discounted sale completes at the allowed amount.
    await window.getByLabel('Cash tendered').fill('200')
    await expect(window.getByTestId('cash-change')).toHaveText('₱93.60')
    await window.getByRole('button', { name: 'Complete Sale · ₱106.40' }).click()

    dialog = window.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Sale complete' })).toBeVisible()
    await expect(dialog.getByTestId('sale-total')).toHaveText('₱106.40')
    await expect(dialog.getByTestId('sale-change')).toHaveText('₱93.60')
  } finally {
    await app.close()
  }
})
