import { expect, test } from '@playwright/test'
import { existsSync } from 'node:fs'
import { launchApp, tempDbPath } from './helpers'

/**
 * M1 smoke test: a fresh install opens on the first-run setup wizard,
 * the window is the POS app and the database file is created.
 * Run via `npm run test:e2e` (builds first).
 */
test('a fresh launch opens the first-run setup wizard', async () => {
  const dbPath = tempDbPath()
  const { app, window } = await launchApp(dbPath)

  try {
    await expect(window.getByRole('heading', { name: 'Welcome to your POS' })).toBeVisible()
    await expect(window.getByRole('button', { name: 'Continue' })).toBeVisible()
    await expect(window.getByLabel('Username')).toHaveCount(0)

    expect(await window.title()).toBe('POS System')
    expect(existsSync(dbPath)).toBe(true)
  } finally {
    await app.close()
  }
})
