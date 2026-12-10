import { _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { hashPassword } from '../../src/main/services/password'

export interface LaunchedApp {
  app: ElectronApplication
  window: Page
}

/** A unique database inside a unique temp directory. */
export function tempDbPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'pos-e2e-')), 'pos-e2e.sqlite')
}

export async function launchApp(
  dbPath: string,
  extraEnv: Record<string, string> = {},
): Promise<LaunchedApp> {
  const env: Record<string, string | undefined> = { ...process.env }
  delete env.POS_IDLE_LOCK_MINUTES
  delete env.ELECTRON_RENDERER_URL
  const app = await electron.launch({
    args: ['.'],
    env: {
      ...env,
      POS_DB_PATH: dbPath,
      POS_USER_DATA: join(dirname(dbPath), 'user-data'),
      NODE_ENV: 'production',
      ...extraEnv,
    } as Record<string, string>,
  })
  const window = await app.firstWindow()
  return { app, window }
}

export interface SetupDetails {
  storeName: string
  fullName: string
  username: string
  password: string
}

export const DEFAULT_SETUP: SetupDetails = {
  storeName: 'E2E Corner Store',
  fullName: 'Ana Admin',
  username: 'admin',
  password: 'test-password-123',
}

/** Drives the three-step wizard from the welcome screen to the dashboard. */
export async function completeSetup(
  window: Page,
  details: SetupDetails = DEFAULT_SETUP,
): Promise<void> {
  await window.getByRole('heading', { name: 'Welcome to your POS' }).waitFor()
  await window.getByRole('button', { name: 'Continue' }).click()

  await window.getByLabel('Store name').fill(details.storeName)
  await window.getByRole('button', { name: 'Continue' }).click()

  await window.getByLabel('Full name').fill(details.fullName)
  await window.getByLabel('Username').fill(details.username)
  await window.getByLabel('Password', { exact: true }).fill(details.password)
  await window.getByLabel('Confirm password').fill(details.password)
  await window.getByRole('button', { name: 'Create account and sign in' }).click()
}

export async function signIn(window: Page, username: string, password: string): Promise<void> {
  await window.getByLabel('Username').fill(username)
  await window.getByLabel('Password', { exact: true }).fill(password)
  await window.getByRole('button', { name: 'Sign in' }).click()
}

export interface SeedUser {
  fullName: string
  username: string
  password: string
  role: 'ADMIN' | 'MANAGER' | 'CASHIER'
  mustChangePassword?: boolean
}

/**
 * Inserts a user straight into the database. The app must be closed first so
 * the seed cannot race the single connection in the main process; this lets a
 * test reach role-specific UI without waiting for User Management (M8).
 */
export function seedUser(dbPath: string, user: SeedUser): void {
  const db = new DatabaseSync(dbPath)
  try {
    const now = new Date().toISOString()
    db.prepare(
      `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
         must_change_password, is_active, failed_attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
    ).run(
      randomUUID(),
      user.username,
      user.username.trim().toLowerCase(),
      user.fullName,
      user.role,
      hashPassword(user.password),
      user.mustChangePassword ? 1 : 0,
      now,
      now,
    )
  } finally {
    db.close()
  }
}
