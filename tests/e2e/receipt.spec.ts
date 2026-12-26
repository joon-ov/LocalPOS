import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DEFAULT_SETUP, completeSetup, launchApp, signIn, tempDbPath } from './helpers'

const UNCATEGORIZED_CATEGORY_ID = '00000000-0000-0000-0000-000000000001'

const PAYMENT_CASES = [
  { label: 'Cash', reference: null },
  { label: 'GCash', reference: 'GC-1234 5678' },
  { label: 'Maya', reference: 'MY-9876' },
  { label: 'Credit/Debit Card', reference: 'CARD-4455' },
] as const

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
  await form.getByLabel('Initial stock').fill('40')
  await form.getByRole('button', { name: 'Create product' }).click()
  await expect(window.getByText('Product created').first()).toBeVisible()
  await expect(window.getByRole('dialog')).toHaveCount(0)
}

function assertPdf(path: string): void {
  const bytes = readFileSync(path)
  expect(statSync(path).size).toBeGreaterThan(1_000)
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
}

/** PNG signature plus the IHDR width, which must be the 2× receipt width. */
function assertPng(path: string, expectedWidth = 760): void {
  const bytes = readFileSync(path)
  expect(statSync(path).size).toBeGreaterThan(1_000)
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR')
  expect(bytes.readUInt32BE(16)).toBe(expectedWidth)
  expect(bytes.readUInt32BE(20)).toBeGreaterThan(0)
}

/**
 * M5: each payment method completes a sale, and the immutable receipt can be
 * saved as a real PDF and PNG with no printer or print dialog involved.
 */
test('completes a sale per payment method and exports a digital receipt', async () => {
  test.setTimeout(180_000)
  const dbPath = tempDbPath()
  const receiptDir = join(dirname(dbPath), 'receipts')
  const { app, window } = await launchApp(dbPath, { POS_E2E_RECEIPT_DIR: receiptDir })

  try {
    await completeSetup(window)
    await openProducts(window)
    await createProduct(window)
    await window.getByRole('link', { name: 'Sales' }).click()
    await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()

    const products = window.getByRole('region', { name: 'Products' })
    const payment = window.getByRole('region', { name: 'Payment' })
    const receipt = window.getByRole('region', { name: 'Receipt preview' })

    for (const [index, paymentCase] of PAYMENT_CASES.entries()) {
      const sequence = String(index + 1).padStart(4, '0')
      const receiptNo = new RegExp(`^INV-\\d{8}-${sequence}$`)

      await products.getByRole('button', { name: 'Add Iced Latte' }).click()
      // ₱100.00 + 12% VAT = ₱112.00.
      await expect(window.getByTestId('grand-total')).toHaveText('₱112.00')

      if (paymentCase.label === 'Cash') {
        await window.getByLabel('Cash tendered').fill('200')
        await expect(window.getByTestId('cash-change')).toHaveText('₱88.00')
      } else {
        await payment.getByRole('button', { name: paymentCase.label }).click()
        await expect(window.getByLabel('Reference number (optional)')).toBeVisible()
        // OQ-24: the reference is optional and stored verbatim when present.
        await window.getByLabel('Reference number (optional)').fill(paymentCase.reference ?? '')
        await expect(payment.getByText('Recorded manually — not processed.')).toBeVisible()
      }

      await window.getByRole('button', { name: 'Complete Sale · ₱112.00' }).click()
      const dialog = window.getByRole('dialog')
      await expect(dialog.getByRole('heading', { name: 'Sale complete' })).toBeVisible()
      await expect(dialog.getByTestId('sale-receipt-no')).toHaveText(receiptNo)
      await expect(dialog.getByTestId('sale-total')).toHaveText('₱112.00')
      await dialog.getByRole('button', { name: 'New Sale' }).click()
      await expect(window.getByRole('dialog')).toHaveCount(0)

      // The final receipt stays on screen and reflects the stored sale.
      await expect(receipt.getByText('PAID')).toBeVisible()
      const shownReceiptNo = (await receipt.getByText(receiptNo).textContent())?.trim() ?? ''
      expect(shownReceiptNo).toMatch(receiptNo)
      await expect(receipt.getByText(paymentCase.label, { exact: true })).toBeVisible()
      if (paymentCase.reference) {
        await expect(receipt.getByText(paymentCase.reference)).toBeVisible()
      }

      const pdfPath = join(receiptDir, `${shownReceiptNo}.pdf`)
      const pngPath = join(receiptDir, `${shownReceiptNo}.png`)

      await receipt.getByRole('button', { name: 'Save PDF' }).click()
      await expect(window.getByText(`Saved ${pdfPath}`)).toBeVisible()
      assertPdf(pdfPath)

      await receipt.getByRole('button', { name: 'Save PNG' }).click()
      await expect(window.getByText(`Saved ${pngPath}`)).toBeVisible()
      assertPng(pngPath)
    }
  } finally {
    await app.close()
  }
})

/** Seeds 20 catalogue rows so the receipt has more lines than fit at once. */
function seedProducts(dbPath: string, count: number): string[] {
  const db = new DatabaseSync(dbPath)
  const names: string[] = []
  try {
    const now = new Date().toISOString()
    const insert = db.prepare(
      `INSERT INTO products (id, sku, name, category_id, price_centavos, cost_centavos,
         track_inventory, stock_qty, low_stock_threshold, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, 10000, 0, 1, 5, 1, 1, ?, ?)`,
    )
    for (let index = 1; index <= count; index += 1) {
      const name = `Item ${String(index).padStart(2, '0')}`
      insert.run(randomUUID(), `RCPT-${String(index).padStart(3, '0')}`, name, UNCATEGORIZED_CATEGORY_ID, now, now)
      names.push(name)
    }
  } finally {
    db.close()
  }
  return names
}

/**
 * AC-RCPT-06 / FR-RCPT-08: a long receipt scrolls its item list while the
 * totals stay pinned at the bottom of the panel.
 */
test('scrolls a 20-line receipt without displacing the totals', async () => {
  test.setTimeout(120_000)
  const dbPath = tempDbPath()

  const setup = await launchApp(dbPath)
  try {
    await completeSetup(setup.window)
  } finally {
    await setup.app.close()
  }
  const names = seedProducts(dbPath, 20)

  const { app, window } = await launchApp(dbPath)
  try {
    await signIn(window, DEFAULT_SETUP.username, DEFAULT_SETUP.password)
    await window.getByRole('link', { name: 'Sales' }).click()
    await expect(window.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()

    const products = window.getByRole('region', { name: 'Products' })
    const receipt = window.getByRole('region', { name: 'Receipt preview' })
    for (const name of names) {
      await products.getByRole('button', { name: `Add ${name}` }).click()
    }

    // 20 × ₱100.00 = ₱2,000.00; 12% VAT = ₱240.00; total ₱2,240.00.
    await expect(window.getByTestId('grand-total')).toHaveText('₱2,240.00')
    await expect(receipt.getByText('Item 20', { exact: true })).toBeAttached()

    const scroll = receipt.locator('div.overflow-y-auto').first()
    const metrics = await scroll.evaluate((element) => ({
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
    }))
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight)

    // Totals remain visible inside the panel, not pushed below the viewport.
    const totals = receipt.getByText('₱2,240.00')
    await expect(totals).toBeVisible()
    const panel = await receipt.boundingBox()
    const totalBox = await totals.boundingBox()
    expect(panel).not.toBeNull()
    expect(totalBox).not.toBeNull()
    if (panel && totalBox) {
      expect(totalBox.y + totalBox.height).toBeLessThanOrEqual(panel.y + panel.height + 1)
    }
  } finally {
    await app.close()
  }
})

/** 64×64 solid magenta PNG so the logo is unmistakable in exported pixels. */
const MAGENTA_LOGO_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAAXNSR0IArs4c6QAAAERlWElmTU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAQKADAAQAAAABAAAAQAAAAABGUUKwAAAAi0lEQVR4Ae3VgQ3AIAwEscD+OweJNc7dgNe5OTu7E/5u+O3/6QZQQHwBBOIBjAIUEF8AgXgAfoIIIBBfAIF4AK4AAgjEF0AgHoArgAAC8QUQiAfgCiCAQHwBBOIBuAIIIBBfAIF4AK4AAgjEF0AgHoArgAAC8QUQiAfgCiCAQHwBBOIBuAIIIBBf4AFTuAN9D/8DSwAAAABJRU5ErkJggg=='

/**
 * AC-SET-14 / FR-RCPT-15: the uploaded store logo (served over
 * `pos-image://branding/logo.webp`) is rendered in the hidden export window
 * before the PNG is captured, not just in the live receipt preview.
 */
test('exports a PNG receipt containing the uploaded store logo', async () => {
  test.setTimeout(120_000)
  const dbPath = tempDbPath()
  const receiptDir = join(dirname(dbPath), 'receipts')
  mkdirSync(receiptDir, { recursive: true })
  const logoPath = join(dirname(dbPath), 'magenta-logo.png')
  writeFileSync(logoPath, Buffer.from(MAGENTA_LOGO_PNG, 'base64'))

  const { app, window } = await launchApp(dbPath, {
    POS_E2E_LOGO_PATH: logoPath,
    POS_E2E_RECEIPT_DIR: receiptDir,
  })
  try {
    await completeSetup(window)
    await window.getByRole('link', { name: 'Settings' }).click()
    await window.getByRole('button', { name: 'Upload logo' }).click()
    await expect(window.getByText('Logo imported. Save settings to apply it.')).toBeVisible()
    await window.getByRole('button', { name: 'Save settings' }).click()
    await expect(window.getByText('Settings saved.').first()).toBeVisible()

    await openProducts(window)
    await createProduct(window)
    await window.getByRole('link', { name: 'Sales' }).click()
    await window.getByRole('region', { name: 'Products' }).getByRole('button', { name: 'Add Iced Latte' }).click()
    await window.getByLabel('Cash tendered').fill('200')
    await window.getByRole('button', { name: 'Complete Sale · ₱112.00' }).click()
    const dialog = window.getByRole('dialog')
    await dialog.getByRole('button', { name: 'New Sale' }).click()

    const receipt = window.getByRole('region', { name: 'Receipt preview' })
    const shownReceiptNo = (await receipt.getByText(/INV-/).first().textContent())?.trim() ?? ''
    const pngPath = join(receiptDir, `${shownReceiptNo}.png`)
    await receipt.getByRole('button', { name: 'Save PNG' }).click()
    await expect(window.getByText(`Saved ${pngPath}`)).toBeVisible()
    assertPng(pngPath)

    const magentaPixels = await app.evaluate(async ({ nativeImage }, path: string) => {
      const image = nativeImage.createFromPath(path)
      const bitmap = image.toBitmap()
      const { width, height } = image.getSize()
      let count = 0
      for (let y = 0; y < Math.min(200, height); y += 1) {
        for (let x = 0; x < width; x += 1) {
          const offset = (y * width + x) * 4
          const [r, g, b] = bitmap.subarray(offset, offset + 3)
          if (r! > 200 && g! < 60 && b! > 200) count += 1
        }
      }
      return count
    }, pngPath)
    expect(magentaPixels).toBeGreaterThan(1_000)
  } finally {
    await app.close()
  }
})

const DEV_MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}

/** Serves the built renderer over loopback to mirror the shared dev-server origin. */
async function startLoopbackRenderer(port: number): Promise<Server> {
  const root = join(process.cwd(), 'out/renderer')
  const server = createServer((req, res) => {
    const urlPath = ((req.url ?? '/').split('?')[0] ?? '/').split('#')[0] ?? '/'
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '')
    try {
      const ext = rel.slice(rel.lastIndexOf('.'))
      res.writeHead(200, { 'Content-Type': DEV_MIME[ext] ?? 'application/octet-stream' })
      res.end(readFileSync(join(root, rel)))
    } catch {
      res.writeHead(404)
      res.end('not found')
    }
  })
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  return server
}

async function windowMetrics(page: Page) {
  const size = await page.evaluate(() => {
    const win = globalThis as unknown as {
      innerWidth: number
      innerHeight: number
      devicePixelRatio: number
    }
    return {
      innerWidth: win.innerWidth,
      innerHeight: win.innerHeight,
      devicePixelRatio: win.devicePixelRatio,
    }
  })
  const overlay = (await page.getByRole('alertdialog', { name: 'Window too small' }).count()) > 0
  return { ...size, overlay }
}

/**
 * PNG export sets 2× zoom on the hidden export window. It must use an isolated
 * in-memory session so the main window never zooms in, shows the min-size
 * overlay, or persists a zoom level that survives a restart.
 */
test('PNG export does not zoom the main window or persist a zoom level', async () => {
  test.setTimeout(180_000)
  const port = 5181
  const origin = `http://127.0.0.1:${port}`
  const server = await startLoopbackRenderer(port)
  const dbPath = tempDbPath()
  const userData = join(dirname(dbPath), 'user-data')
  const receiptDir = join(dirname(dbPath), 'receipts')
  const env = {
    POS_E2E_RECEIPT_DIR: receiptDir,
    ELECTRON_RENDERER_URL: origin,
  }

  try {
    const { app, window } = await launchApp(dbPath, env)
    try {
      await completeSetup(window)
      await openProducts(window)
      await createProduct(window)
      await window.getByRole('link', { name: 'Sales' }).click()
      const products = window.getByRole('region', { name: 'Products' })
      const receipt = window.getByRole('region', { name: 'Receipt preview' })
      await products.getByRole('button', { name: 'Add Iced Latte' }).click()
      await window.getByLabel('Cash tendered').fill('200')
      await window.getByRole('button', { name: 'Complete Sale · ₱112.00' }).click()
      await window.getByRole('dialog').getByRole('button', { name: 'New Sale' }).click()

      const before = await windowMetrics(window)
      expect(before.innerWidth).toBeGreaterThanOrEqual(1180)
      expect(before.overlay).toBe(false)

      await receipt.getByRole('button', { name: 'Save PDF' }).click()
      await expect(window.getByText(/Saved .*\.pdf/)).toBeVisible()
      await receipt.getByRole('button', { name: 'Save PNG' }).click()
      await expect(window.getByText(/Saved .*\.png/)).toBeVisible()

      const after = await windowMetrics(window)
      expect(after).toEqual(before)
      expect(after.overlay).toBe(false)

      const prefsPath = join(userData, 'Preferences')
      const prefs = existsSync(prefsPath) ? JSON.parse(readFileSync(prefsPath, 'utf8')) : {}
      const zoomLevels = prefs?.partition?.per_host_zoom_levels ?? {}
      expect(JSON.stringify(zoomLevels)).not.toContain('127.0.0.1')
    } finally {
      await app.close()
    }

    // Restart with the same userData: the layout is still normal.
    const relaunched = await launchApp(dbPath, env)
    try {
      await signIn(relaunched.window, DEFAULT_SETUP.username, DEFAULT_SETUP.password)
      const metrics = await windowMetrics(relaunched.window)
      expect(metrics.innerWidth).toBeGreaterThanOrEqual(1180)
      expect(metrics.innerHeight).toBeGreaterThanOrEqual(720)
      expect(metrics.overlay).toBe(false)
    } finally {
      await relaunched.app.close()
    }
  } finally {
    server.close()
  }
})

/** Existing installs with a bad persisted zoom level recover on startup. */
test('recovers an install that already persisted a 2x zoom level', async () => {
  test.setTimeout(120_000)
  const port = 5182
  const origin = `http://127.0.0.1:${port}`
  const server = await startLoopbackRenderer(port)
  const dbPath = tempDbPath()
  const env = { ELECTRON_RENDERER_URL: origin }

  try {
    // Simulate an install affected by the old shared-session PNG export.
    const affected = await launchApp(dbPath, env)
    try {
      await completeSetup(affected.window)
      await affected.app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(2)
      })
    } finally {
      await affected.app.close()
    }
    const prefs = JSON.parse(readFileSync(join(dirname(dbPath), 'user-data', 'Preferences'), 'utf8'))
    expect(JSON.stringify(prefs?.partition?.per_host_zoom_levels ?? {})).toContain('3.8017840169239308')

    const { app, window } = await launchApp(dbPath, env)
    try {
      await signIn(window, DEFAULT_SETUP.username, DEFAULT_SETUP.password)
      const zoomFactor = await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor(),
      )
      expect(zoomFactor).toBe(1)
      const metrics = await windowMetrics(window)
      expect(metrics.innerWidth).toBeGreaterThanOrEqual(1180)
      expect(metrics.innerHeight).toBeGreaterThanOrEqual(720)
      expect(metrics.overlay).toBe(false)
    } finally {
      await app.close()
    }
  } finally {
    server.close()
  }
})
