import { expect, test, _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * M0 smoke test: the packaged Electron app starts, opens the database,
 * applies migrations and renders the scaffold through the preload bridge.
 * Run via `npm run test:e2e` (builds first).
 */
test('launches and renders the M0 scaffold', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'pos-e2e-'))
  const app = await electron.launch({
    args: ['.'],
    env: {
      ...process.env,
      POS_DB_PATH: join(dataDir, 'pos-e2e.sqlite'),
      NODE_ENV: 'production',
    },
  })

  try {
    const window = await app.firstWindow()

    await expect(window.getByText('M0 · Scaffold')).toBeVisible()
    await expect(window.getByText('What this build includes')).toBeVisible()
    await expect(window.getByText('Schema version', { exact: true })).toBeVisible()
    await expect(window.getByText('SQLite', { exact: true })).toBeVisible()

    expect(await window.title()).toBe('POS System')
  } finally {
    await app.close()
  }
})
