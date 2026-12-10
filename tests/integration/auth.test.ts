import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../../src/main/db/connection'
import type { DatabasePort } from '../../src/main/db/port'
import { migrate } from '../../src/main/db/migrate'
import { AppError } from '../../src/shared/errors'
import { SETTING_KEYS } from '../../src/shared/constants'
import type { SetupInput } from '../../src/shared/schemas'
import type { SessionEvent } from '../../src/shared/types'
import { checkAccess } from '../../src/main/ipc/policy'
import { SettingsService } from '../../src/main/services/settings.service'
import { AuditService } from '../../src/main/services/audit.service'
import { SessionService } from '../../src/main/services/session.service'
import { AuthService } from '../../src/main/services/auth.service'
import { verifyPassword } from '../../src/main/services/password'

const PASSWORD = 'initial-passphrase'

interface AuditRow {
  action: string
  username: string | null
  user_id: string | null
  details: string | null
}

interface UserRow {
  id: string
  username: string
  username_norm: string
  role: string
  password_hash: string
  must_change_password: number
  is_active: number
  failed_attempts: number
  locked_until: string | null
  last_login_at: string | null
}

let db: DatabasePort
let settings: SettingsService
let audit: AuditService
let sessions: SessionService
let auth: AuthService
let events: SessionEvent[]
let clock: number

function setupInput(overrides: Partial<SetupInput['admin']> = {}): SetupInput {
  return {
    store: { name: 'Corner Store', address: '1 Main St', contact: '555-0100', tin: '123-456' },
    admin: {
      fullName: 'Ana Admin',
      username: 'Admin',
      password: PASSWORD,
      confirmPassword: PASSWORD,
      ...overrides,
    },
  }
}

function capture(fn: () => unknown): AppError {
  try {
    fn()
  } catch (error) {
    if (error instanceof AppError) return error
    throw error
  }
  throw new Error('Expected an AppError to be thrown')
}

function userRow(username = 'admin'): UserRow {
  const row = db
    .prepare('SELECT * FROM users WHERE username_norm = ?')
    .get<UserRow>(username)
  if (!row) throw new Error(`Missing user ${username}`)
  return row
}

function auditRows(): AuditRow[] {
  return db
    .prepare('SELECT action, username, user_id, details FROM audit_log ORDER BY rowid')
    .all<AuditRow>()
}

beforeEach(() => {
  delete process.env.POS_IDLE_LOCK_MINUTES
  db = openDatabase(':memory:')
  migrate(db)
  settings = new SettingsService(db)
  audit = new AuditService(db)
  events = []
  clock = Date.parse('2026-12-09T03:00:00.000Z')
  sessions = new SessionService(
    settings,
    (event) => events.push(event),
    () => clock,
  )
  auth = new AuthService(db, settings, audit, sessions, { now: () => new Date(clock) })
})

afterEach(() => {
  sessions.stopIdleTimer()
  db.close()
})

describe('first-run setup', () => {
  it('creates exactly one Admin, signs in, writes settings and an audit row', () => {
    expect(auth.isSetupRequired()).toBe(true)

    const session = auth.createAdmin(setupInput())

    expect(session.user.role).toBe('ADMIN')
    expect(session.user.username).toBe('Admin')
    expect(session.user.fullName).toBe('Ana Admin')
    expect(session.permissions).toEqual(expect.arrayContaining(['users.manage', 'settings.manage']))
    expect(session.mustChangePassword).toBe(false)

    expect(auth.isSetupRequired()).toBe(false)
    const users = db.prepare('SELECT COUNT(*) AS total FROM users').get<{ total: number }>()
    expect(Number(users?.total)).toBe(1)

    expect(settings.get(SETTING_KEYS.storeName)).toBe('Corner Store')
    expect(settings.get(SETTING_KEYS.storeAddress)).toBe('1 Main St')

    const rows = auditRows()
    expect(rows.map((row) => row.action)).toContain('SETUP_COMPLETED')
    expect(rows.find((row) => row.action === 'SETUP_COMPLETED')?.username).toBe('Admin')
  })

  it('cannot run twice (CONFLICT)', () => {
    auth.createAdmin(setupInput())
    const error = capture(() => auth.createAdmin(setupInput()))
    expect(error.code).toBe('CONFLICT')
    const users = db.prepare('SELECT COUNT(*) AS total FROM users').get<{ total: number }>()
    expect(Number(users?.total)).toBe(1)
  })

  it('rejects a password that fails the policy with a field error', () => {
    const error = capture(() => auth.createAdmin(setupInput({ password: 'short', confirmPassword: 'short' })))
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fields?.['admin.password']).toMatch(/at least 8/i)
    expect(auth.isSetupRequired()).toBe(true)
  })
})

describe('login', () => {
  beforeEach(() => {
    auth.createAdmin(setupInput())
  })

  it('accepts a case-insensitive, trimmed username and records success', () => {
    const session = auth.login({ username: '  ADMIN ', password: PASSWORD })
    expect(session.user.username).toBe('Admin')
    expect(session.user.role).toBe('ADMIN')

    const user = userRow()
    expect(Number(user.failed_attempts)).toBe(0)
    expect(user.locked_until).toBeNull()
    expect(user.last_login_at).toBe(new Date(clock).toISOString())

    const actions = auditRows().map((row) => row.action)
    expect(actions).toContain('LOGIN_SUCCESS')
  })

  it('never exposes a password, hash or salt in the session DTO', () => {
    const session = auth.login({ username: 'admin', password: PASSWORD })
    const serialized = JSON.stringify(session)
    expect(serialized).not.toContain('scrypt')
    expect(serialized).not.toContain('password_hash')
    expect(serialized).not.toContain(PASSWORD)
  })

  it('returns one generic error and audits a bad password without the value', () => {
    const error = capture(() => auth.login({ username: 'admin', password: 'wrong-secret' }))
    expect(error.code).toBe('AUTH_INVALID_CREDENTIALS')
    expect(error.message).toBe('Incorrect username or password.')

    expect(Number(userRow().failed_attempts)).toBe(1)

    const failed = auditRows().filter((row) => row.action === 'LOGIN_FAILED')
    expect(failed).toHaveLength(1)
    expect(failed[0]?.details).toContain('BAD_PASSWORD')
    expect(JSON.stringify(failed)).not.toContain('wrong-secret')
  })

  it('returns the same generic error for an unknown username and audits the typed name', () => {
    const error = capture(() => auth.login({ username: '  Ghost ', password: 'whatever' }))
    expect(error.code).toBe('AUTH_INVALID_CREDENTIALS')
    expect(error.message).toBe('Incorrect username or password.')

    const failed = auditRows().filter((row) => row.action === 'LOGIN_FAILED')
    expect(failed).toHaveLength(1)
    expect(failed[0]?.username).toBe('Ghost')
    expect(failed[0]?.user_id).toBeNull()
    expect(failed[0]?.details).toContain('UNKNOWN_USER')
  })

  it('locks after the configured failures and refuses the correct password until expiry', () => {
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const error = capture(() => auth.login({ username: 'admin', password: 'nope' }))
      expect(error.code).toBe('AUTH_INVALID_CREDENTIALS')
      expect(Number(userRow().failed_attempts)).toBe(attempt)
    }

    const lockError = capture(() => auth.login({ username: 'admin', password: 'nope' }))
    expect(lockError.code).toBe('AUTH_LOCKED')
    expect(lockError.retryAfterSeconds).toBe(60)
    expect(lockError.message).toMatch(/Too many attempts\. Try again in 1:00\./)
    expect(userRow().locked_until).not.toBeNull()
    expect(Number(userRow().failed_attempts)).toBe(0)
    expect(
      auditRows().some((row) => row.action === 'LOGIN_LOCKED' && row.details?.includes('TOO_MANY_FAILURES')),
    ).toBe(true)

    const blocked = capture(() => auth.login({ username: 'admin', password: PASSWORD }))
    expect(blocked.code).toBe('AUTH_LOCKED')

    clock += 61_000
    const session = auth.login({ username: 'admin', password: PASSWORD })
    expect(session.user.username).toBe('Admin')
    expect(userRow().locked_until).toBeNull()
    expect(Number(userRow().failed_attempts)).toBe(0)
  })

  it('rejects an inactive account with the deactivation message', () => {
    db.prepare('UPDATE users SET is_active = 0 WHERE username_norm = ?').run('admin')
    const error = capture(() => auth.login({ username: 'admin', password: PASSWORD }))
    expect(error.code).toBe('FORBIDDEN')
    expect(error.message).toMatch(/deactivated/i)
    expect(auditRows().some((row) => row.action === 'LOGIN_FAILED' && row.details?.includes('INACTIVE'))).toBe(true)
  })
})

describe('password change', () => {
  it('blocks protected channels while a change is forced, then clears the flag', () => {
    auth.createAdmin(setupInput())
    db.prepare('UPDATE users SET must_change_password = 1 WHERE username_norm = ?').run('admin')

    const forcedSession = auth.login({ username: 'admin', password: PASSWORD })
    expect(forcedSession.mustChangePassword).toBe(true)

    const denied = checkAccess({}, forcedSession)
    expect(denied?.code).toBe('FORBIDDEN')
    expect(checkAccess({ allowDuringPasswordChange: true }, forcedSession)).toBeNull()

    const updated = auth.changePassword({
      newPassword: 'another-passphrase',
      confirmPassword: 'another-passphrase',
    })
    expect(updated.mustChangePassword).toBe(false)

    const user = userRow()
    expect(Number(user.must_change_password)).toBe(0)
    expect(verifyPassword('another-passphrase', user.password_hash)).toBe(true)
    expect(verifyPassword(PASSWORD, user.password_hash)).toBe(false)
    expect(auditRows().map((row) => row.action)).toContain('PASSWORD_CHANGED_FORCED')
  })

  it('requires and verifies the current password for a voluntary change', () => {
    auth.createAdmin(setupInput())

    const wrong = capture(() =>
      auth.changePassword({
        currentPassword: 'not-the-password',
        newPassword: 'another-passphrase',
        confirmPassword: 'another-passphrase',
      }),
    )
    expect(wrong.code).toBe('VALIDATION_ERROR')
    expect(wrong.fields?.currentPassword).toMatch(/incorrect/i)

    const reused = capture(() =>
      auth.changePassword({
        currentPassword: PASSWORD,
        newPassword: PASSWORD,
        confirmPassword: PASSWORD,
      }),
    )
    expect(reused.code).toBe('VALIDATION_ERROR')
    expect(reused.fields?.newPassword).toMatch(/different/i)

    const updated = auth.changePassword({
      currentPassword: PASSWORD,
      newPassword: 'another-passphrase',
      confirmPassword: 'another-passphrase',
    })
    expect(updated.mustChangePassword).toBe(false)
    expect(verifyPassword('another-passphrase', userRow().password_hash)).toBe(true)
    expect(auditRows().map((row) => row.action)).toContain('PASSWORD_CHANGED')
  })

  it('rejects a new password equal to the username', () => {
    auth.createAdmin(
      setupInput({ username: 'storekeeper', password: 'initial-passphrase' }),
    )
    const error = capture(() =>
      auth.changePassword({
        currentPassword: 'initial-passphrase',
        newPassword: 'storekeeper',
        confirmPassword: 'storekeeper',
      }),
    )
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(error.fields?.newPassword).toMatch(/username/i)
  })
})

describe('idle session handling', () => {
  it('expires after the configured idle period and notifies once', () => {
    settings.set(SETTING_KEYS.idleLockMinutes, '1')
    auth.createAdmin(setupInput())

    expect(sessions.require().user.username).toBe('Admin')

    clock += 30_000
    expect(sessions.checkIdle()).toBe(false)
    expect(sessions.get()).not.toBeNull()

    clock += 31_000
    expect(sessions.checkIdle()).toBe(true)
    expect(sessions.get()).toBeNull()
    expect(events).toEqual([{ type: 'LOCKED', reason: 'IDLE' }])

    const error = capture(() => sessions.require())
    expect(error.code).toBe('AUTH_REQUIRED')
  })

  it('emits ENDED on logout and clears the session', () => {
    auth.createAdmin(setupInput())
    sessions.end('LOGOUT')
    expect(sessions.get()).toBeNull()
    expect(events).toEqual([{ type: 'ENDED', reason: 'LOGOUT' }])
  })
})
