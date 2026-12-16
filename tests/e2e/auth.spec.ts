import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { DEFAULT_SETUP, completeSetup, launchApp, seedUser, signIn, tempDbPath } from './helpers'

const CASHIER = {
  fullName: 'Cara Cashier',
  username: 'cara',
  password: 'cashier-pass-123',
  role: 'CASHIER' as const,
}

async function expectDashboard(window: Page): Promise<void> {
  await expect(window.getByRole('heading', { level: 2, name: 'Dashboard' })).toBeVisible()
}

test('setup signs the admin in; a relaunch requires login and accepts a mixed-case username', async () => {
  const dbPath = tempDbPath()

  const first = await launchApp(dbPath)
  try {
    await expect(first.window.getByRole('heading', { name: 'Welcome to your POS' })).toBeVisible()
    await completeSetup(first.window)

    await expectDashboard(first.window)
    await expect(
      first.window.getByRole('heading', { name: 'Welcome, Ana Admin' }),
    ).toBeVisible()
    await expect(first.window.getByText('Sign in to continue')).toHaveCount(0)
  } finally {
    await first.app.close()
  }

  // Sessions are in-memory only: closing the app always returns to login.
  const second = await launchApp(dbPath)
  try {
    await expect(second.window.getByText('Sign in to continue')).toBeVisible()
    await expect(second.window.getByRole('heading', { name: 'Welcome to your POS' })).toHaveCount(0)

    // FR-AUTH-03: usernames are trimmed and case-insensitive.
    await signIn(second.window, '  ADMIN ', DEFAULT_SETUP.password)

    await expectDashboard(second.window)
    await expect(
      second.window.getByRole('heading', { name: 'Welcome, Ana Admin' }),
    ).toBeVisible()
  } finally {
    await second.app.close()
  }
})

test('five consecutive failures lock the form with a countdown', async () => {
  const dbPath = tempDbPath()
  const { app, window } = await launchApp(dbPath)

  try {
    await completeSetup(window)
    await expectDashboard(window)

    await window.getByRole('button', { name: 'Log out' }).click()
    await expect(window.getByText('Sign in to continue')).toBeVisible()

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await signIn(window, DEFAULT_SETUP.username, 'definitely-wrong')
      if (attempt < 5) {
        await expect(window.getByRole('alert')).toHaveText('Incorrect username or password.')
      }
    }

    // FR-AUTH-12/13: the fifth failure locks and disables the form.
    await expect(window.getByRole('alert')).toHaveText(
      /Too many attempts\. Try again in \d:\d\d\./,
    )
    const submit = window.getByRole('button', { name: /^Try again in / })
    await expect(submit).toBeDisabled()

    // The correct password is still refused while locked.
    await window.getByLabel('Password', { exact: true }).fill(DEFAULT_SETUP.password)
    await expect(submit).toBeDisabled()
  } finally {
    await app.close()
  }
})

test('an idle session locks itself and the user can sign back in', async () => {
  const dbPath = tempDbPath()
  // Test-only override: 0.05 minutes = 3 seconds (checked every 5 seconds).
  const { app, window } = await launchApp(dbPath, { POS_IDLE_LOCK_MINUTES: '0.05' })

  try {
    await completeSetup(window)
    await expectDashboard(window)

    await expect(window.getByText('Session locked due to inactivity.')).toBeVisible({
      timeout: 20_000,
    })

    await signIn(window, DEFAULT_SETUP.username, DEFAULT_SETUP.password)
    await expectDashboard(window)
  } finally {
    await app.close()
  }
})

test('a cashier lands on Sales and sees only permitted navigation', async () => {
  const dbPath = tempDbPath()

  const setup = await launchApp(dbPath)
  try {
    await completeSetup(setup.window)
    await expectDashboard(setup.window)
  } finally {
    await setup.app.close()
  }

  seedUser(dbPath, CASHIER)

  const { app, window: page } = await launchApp(dbPath)
  try {
    await expect(page.getByText('Sign in to continue')).toBeVisible()
    await signIn(page, CASHIER.username, CASHIER.password)

    // Cashiers land on Sales (ui-design §5).
    await expect(page.getByRole('heading', { level: 1, name: 'Sales' })).toBeVisible()
    await expect.poll(() => page.evaluate<string>('window.location.hash')).toBe('#/sales')

    const nav = page.getByRole('navigation', { name: 'Main navigation' })
    await expect(nav.getByRole('link', { name: 'Dashboard' })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'Sales' })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'History' })).toBeVisible()
    expect(await nav.getByRole('link').count()).toBe(3)
    await expect(nav.getByRole('link', { name: 'Products' })).toHaveCount(0)
    await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0)

    // Deep links to unpermitted screens fall back to the landing route.
    await page.evaluate("window.location.hash = '#/reports'")
    await expect.poll(() => page.evaluate<string>('window.location.hash')).toBe('#/sales')

    await page.getByRole('button', { name: 'Log out' }).click()
    await expect(page.getByText('Sign in to continue')).toBeVisible()
  } finally {
    await app.close()
  }
})
