import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { migrate } from '../../src/main/db/migrate'
import type { Logger } from '../../src/main/logger'
import type { IpcContext } from '../../src/main/ipc/context'
import { registerHandler } from '../../src/main/ipc/guard'
import { registerIpc } from '../../src/main/ipc'
import { SETTING_KEYS } from '../../src/shared/constants'
import type { SetupInput } from '../../src/shared/schemas'
import type { Result, Session } from '../../src/shared/types'
import { AuditService } from '../../src/main/services/audit.service'
import { AuthService } from '../../src/main/services/auth.service'
import { CategoryService } from '../../src/main/services/category.service'
import { ProductGroupService } from '../../src/main/services/group.service'
import { ImageService } from '../../src/main/services/image.service'
import type { ImageTranscoder } from '../../src/main/services/image.service'
import { InventoryService } from '../../src/main/services/inventory.service'
import { ProductService } from '../../src/main/services/product.service'
import { ReceiptExportService } from '../../src/main/services/receipt.service'
import { SaleService } from '../../src/main/services/sale.service'
import { SessionService } from '../../src/main/services/session.service'
import { SettingsService } from '../../src/main/services/settings.service'

/** The catalog channels never transcode in these tests; a stub is enough. */
const unusedTranscoder: ImageTranscoder = {
  transcode: () => Promise.reject(new Error('not used in this suite')),
}

/** Capture the channels `registerHandler` installs without starting Electron. */
const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, input: unknown) => Promise<unknown>>(),
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (
      channel: string,
      handler: (event: unknown, input: unknown) => Promise<unknown>,
    ): void => {
      handlers.set(channel, handler)
    },
  },
}))

const TRUSTED_URL = 'file:///app/out/renderer/index.html'
const PASSWORD = 'initial-passphrase'

interface LogCall {
  level: 'info' | 'warn' | 'error'
  message: string
  meta?: Record<string, unknown>
}

let db: DatabasePort
let settings: SettingsService
let sessions: SessionService
let auth: AuthService
let context: IpcContext
let logs: LogCall[]

const logger: Logger = {
  info: (message, meta) => logs.push({ level: 'info', message, meta }),
  warn: (message, meta) => logs.push({ level: 'warn', message, meta }),
  error: (message, meta) => logs.push({ level: 'error', message, meta }),
}

function setupInput(overrides: Partial<SetupInput['admin']> = {}): SetupInput {
  return {
    store: { name: 'Corner Store', address: '', contact: '', tin: '' },
    admin: {
      fullName: 'Ana Admin',
      username: 'admin',
      password: PASSWORD,
      confirmPassword: PASSWORD,
      ...overrides,
    },
  }
}

async function invoke<T>(
  channel: string,
  input?: unknown,
  url: string = TRUSTED_URL,
): Promise<Result<T>> {
  const handler = handlers.get(channel)
  if (!handler) throw new Error(`Channel not registered: ${channel}`)
  return (await handler({ senderFrame: { url } }, input)) as Result<T>
}

function allLogText(): string {
  return JSON.stringify(logs)
}

beforeEach(() => {
  handlers.clear()
  logs = []
  db = openDatabase(':memory:')
  migrate(db)
  settings = new SettingsService(db)
  const audit = new AuditService(db)
  sessions = new SessionService(settings)
  auth = new AuthService(db, settings, audit, sessions)
  const images = new ImageService(mkdtempSync(join(tmpdir(), 'pos-ipc-images-')), unusedTranscoder)
  const categories = new CategoryService(db, audit)
  const products = new ProductService(db, settings, audit, images)
  const groups = new ProductGroupService(db, settings, audit, images, products)
  const inventory = new InventoryService(db, audit)
  const sales = new SaleService(db, settings, audit)
  const salesExport = {
    export: async () => ({ cancelled: true as const }),
    showInFolder: () => ({ ok: true as const }),
  } as never
  const reports = {
    dashboard: () => ({}) ,
  } as never
  const reportExport = {
    export: async () => ({ cancelled: true as const }),
    showInFolder: () => ({ ok: true as const }),
  } as never
  const receipts = new ReceiptExportService({
    sales,
    renderer: { render: async () => {} },
    chooseSavePath: async () => null,
    showItemInFolder: () => {},
    logger,
  })
  context = {
    db,
    settings,
    sessions,
    auth,
    audit,
    categories,
    products,
    groups,
    images,
    inventory,
    sales,
    salesExport,
    reports,
    reportExport,
    receipts,
    users: {} as never,
    backup: {} as never,
    updates: {} as never,
    logger,
    trustedOrigins: ['file:///app/out/renderer/'],
    appVersion: '0.0.0-test',
    dbPath: ':memory:',
    isPackaged: true,
    platform: 'darwin',
    userDataPath: '',
    logPath: '',
    pickLogo: async () => ({ cancelled: true as const }),
    pickBackupDestination: async () => null,
    pickRestoreFolder: async () => null,
  }
  registerIpc(context)
})

afterEach(() => {
  sessions.stopIdleTimer()
  db.close()
})

describe('IPC guard pipeline', () => {
  it('registers the implemented channels', () => {
    expect([...handlers.keys()].sort()).toEqual(
      [
        'app.info',
        'auth.changePassword',
        'auth.lock',
        'auth.login',
        'auth.logout',
        'auth.session',
        'categories.create',
        'categories.list',
        'categories.setActive',
        'categories.update',
        'groups.archive',
        'groups.create',
        'groups.delete',
        'groups.get',
        'groups.list',
        'groups.restore',
        'groups.update',
        'images.pickAndImport',
        'inventory.adjust',
        'inventory.list',
        'inventory.movements',
        'inventory.reconcile',
        'onboarding.createAdmin',
        'onboarding.status',
        'products.create',
        'products.delete',
        'products.get',
        'products.list',
        'products.setActive',
        'products.update',
        'receipt.export',
        'receipt.showInFolder',
        'reports.cashiers',
        'reports.categories',
        'reports.export',
        'reports.inventory',
        'reports.payments',
        'reports.summary',
        'reports.timeseries',
        'reports.topProducts',
        'sales.cashiers',
        'sales.context',
        'sales.dashboard',
        'sales.exportCsv',
        'sales.finalize',
        'sales.get',
        'sales.list',
        'sales.void',
        'settings.backupCreate',
        'settings.diagnostics',
        'settings.get',
        'settings.pickLogo',
        'settings.reconcileInventory',
        'settings.restore',
        'settings.update',
        'updates.check',
        'updates.download',
        'updates.install',
        'updates.openRelease',
        'updates.status',
        'users.create',
        'users.list',
        'users.resetPassword',
        'users.setActive',
        'users.update',
        'variant.archive',
        'variant.create',
        'variant.restore',
        'variant.update',
      ].sort(),
    )
  })

  it('rejects an untrusted sender before running the handler', async () => {
    const result = await invoke('app.info', undefined, 'https://evil.example/')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('FORBIDDEN')
    expect(logs.at(-1)).toMatchObject({ message: 'ipc.rejected', meta: { code: 'FORBIDDEN' } })
  })

  it('serves public channels without a session', async () => {
    const info = await invoke<{ storeName: string; appName: string }>('app.info')
    expect(info.ok).toBe(true)
    if (!info.ok) return
    expect(info.data.appName).toBe('POS System')
    expect(info.data.storeName).toBe('My Store')

    const onboarding = await invoke<{ needsSetup: boolean }>('onboarding.status')
    expect(onboarding.ok).toBe(true)
    if (onboarding.ok) expect(onboarding.data.needsSetup).toBe(true)
  })

  it('rejects protected channels without a session with AUTH_REQUIRED', async () => {
    const result = await invoke('auth.logout')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('AUTH_REQUIRED')
    expect(result.error.message).toBe('Please sign in again.')
  })

  it('validates input with Zod and returns field errors', async () => {
    const result = await invoke('auth.login', { username: 'admin' })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('VALIDATION_ERROR')
    expect(result.error.fields?.password).toBeTruthy()
    // Validation happens after the session check; the password value never reaches a log.
    expect(allLogText()).not.toContain(PASSWORD)
  })

  it('runs setup once, signs in, and refuses a second setup', async () => {
    const created = await invoke<Session>('onboarding.createAdmin', setupInput())
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.data.user.role).toBe('ADMIN')
    expect(JSON.stringify(created.data)).not.toContain('scrypt')

    const again = await invoke('onboarding.createAdmin', setupInput())
    expect(again.ok).toBe(false)
    if (!again.ok) expect(again.error.code).toBe('CONFLICT')

    const audit = db
      .prepare("SELECT action FROM audit_log ORDER BY rowid")
      .all<{ action: string }>()
    expect(audit.map((row) => row.action)).toContain('SETUP_COMPLETED')
  })

  it('never logs a submitted password on a failed login', async () => {
    await invoke('onboarding.createAdmin', setupInput())
    await invoke('auth.logout')

    const failed = await invoke('auth.login', { username: 'admin', password: 'wrong-secret' })
    expect(failed.ok).toBe(false)
    if (!failed.ok) expect(failed.error.code).toBe('AUTH_INVALID_CREDENTIALS')

    expect(allLogText()).not.toContain('wrong-secret')
    expect(logs.at(-1)).toMatchObject({
      message: 'ipc.rejected',
      meta: { channel: 'auth.login', code: 'AUTH_INVALID_CREDENTIALS' },
    })
  })

  it('logout ends the session and records an audit row', async () => {
    await invoke('onboarding.createAdmin', setupInput())

    const logout = await invoke('auth.logout')
    expect(logout.ok).toBe(true)

    const current = await invoke<Session | null>('auth.session')
    expect(current.ok).toBe(true)
    if (current.ok) expect(current.data).toBeNull()

    const audit = db
      .prepare("SELECT action FROM audit_log ORDER BY rowid")
      .all<{ action: string }>()
    expect(audit.map((row) => row.action)).toContain('LOGOUT')
  })
})

describe('channel policy', () => {
  it('blocks unknown protected channels while a password change is forced', async () => {
    await invoke('onboarding.createAdmin', setupInput())
    db.prepare('UPDATE users SET must_change_password = 1').run()
    await invoke('auth.logout')
    await invoke('auth.login', { username: 'admin', password: PASSWORD })

    // A later milestone's channel with no exemption must stay blocked.
    registerHandler('products.list', context, () => ({ items: [] }))

    const blocked = await invoke('products.list')
    expect(blocked.ok).toBe(false)
    if (!blocked.ok) {
      expect(blocked.error.code).toBe('FORBIDDEN')
      expect(blocked.error.message).toBe('Change your password to continue.')
    }
  })

  it('enforces the role list for a channel', async () => {
    settings.set(SETTING_KEYS.storeName, 'Corner Store')
    registerHandler('reports.view', context, () => ({ rows: [] }), { roles: ['ADMIN', 'MANAGER'] })

    db.prepare(
      `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
         must_change_password, is_active, failed_attempts, created_at, updated_at)
       VALUES ('u-cashier', 'cara', 'cara', 'Cara Cashier', 'CASHIER', 'x', 0, 1, 0, 'now', 'now')`,
    ).run()
    sessions.start({
      id: 'u-cashier',
      username: 'cara',
      fullName: 'Cara Cashier',
      role: 'CASHIER',
      mustChangePassword: false,
    })

    const denied = await invoke('reports.view')
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN')

    sessions.start({
      id: 'u-admin',
      username: 'admin',
      fullName: 'Ana Admin',
      role: 'ADMIN',
      mustChangePassword: false,
    })
    const allowed = await invoke('reports.view')
    expect(allowed.ok).toBe(true)
  })
})
