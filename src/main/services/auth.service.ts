import { randomUUID } from 'node:crypto'
import { SETTING_KEYS } from '../../shared/constants'
import type { Role } from '../../shared/constants'
import { AppError } from '../../shared/errors'
import { normalizeUsername, validateNewPassword } from '../../shared/password-policy'
import type { ChangePasswordInput, LoginInput, SetupInput } from '../../shared/schemas'
import type { Session } from '../../shared/types'
import { withTransaction } from '../db/transaction'
import type { DatabasePort } from '../db/port'
import type { AuditService } from './audit.service'
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password'
import type { SessionService } from './session.service'
import type { SettingsService } from './settings.service'

interface UserRow {
  id: string
  username: string
  username_norm: string
  full_name: string
  role: Role
  password_hash: string
  must_change_password: number
  is_active: number
  failed_attempts: number
  locked_until: string | null
  last_login_at: string | null
}

export interface AuthServiceOptions {
  now?: () => Date
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(1, Math.ceil(totalSeconds))
  const minutes = Math.floor(safe / 60)
  return `${minutes}:${String(safe % 60).padStart(2, '0')}`
}

const INVALID_CREDENTIALS = (): AppError =>
  new AppError('AUTH_INVALID_CREDENTIALS', 'Incorrect username or password.')

/**
 * Authentication and first-run setup (feature 01, architecture §9).
 * Startup always requires credentials: sessions live in SessionService memory.
 */
export class AuthService {
  constructor(
    private readonly db: DatabasePort,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly options: AuthServiceOptions = {}
  ) {}

  private now(): Date {
    return this.options.now?.() ?? new Date()
  }

  private minPasswordLength(): number {
    return Math.max(1, this.settings.getInt(SETTING_KEYS.minPasswordLength, 8))
  }

  isSetupRequired(): boolean {
    const row = this.db.prepare('SELECT COUNT(*) AS total FROM users').get<{ total: number }>()
    return Number(row?.total ?? 0) === 0
  }

  createAdmin(input: SetupInput): Session {
    if (!this.isSetupRequired()) {
      throw new AppError('CONFLICT', 'This store is already set up.')
    }

    const username = input.admin.username.trim()
    const usernameNorm = normalizeUsername(username)
    const policyError = validateNewPassword(input.admin.password, {
      minLength: this.minPasswordLength(),
      username: usernameNorm,
      storeName: input.store.name
    })
    if (policyError) {
      throw new AppError('VALIDATION_ERROR', policyError, { 'admin.password': policyError })
    }

    const id = randomUUID()
    const timestamp = this.now().toISOString()
    const passwordHash = hashPassword(input.admin.password)

    withTransaction(this.db, () => {
      // Re-check inside the transaction so setup cannot run twice.
      if (!this.isSetupRequired()) {
        throw new AppError('CONFLICT', 'This store is already set up.')
      }

      this.db
        .prepare(
          `INSERT INTO users (id, username, username_norm, full_name, role, password_hash,
             must_change_password, is_active, failed_attempts, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'ADMIN', ?, 0, 1, 0, ?, ?)`
        )
        .run(id, username, usernameNorm, input.admin.fullName, passwordHash, timestamp, timestamp)

      const upsertSetting = this.db.prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      upsertSetting.run(SETTING_KEYS.storeName, input.store.name, timestamp)
      upsertSetting.run(SETTING_KEYS.storeAddress, input.store.address, timestamp)
      upsertSetting.run(SETTING_KEYS.storeContact, input.store.contact, timestamp)
      upsertSetting.run(SETTING_KEYS.storeTin, input.store.tin, timestamp)

      this.audit.record({
        userId: id,
        username,
        action: 'SETUP_COMPLETED',
        entity: 'user',
        entityId: id,
        details: { storeName: input.store.name, role: 'ADMIN' },
        createdAt: timestamp
      })
    })

    this.settings.invalidate()

    return this.sessions.start({
      id,
      username,
      fullName: input.admin.fullName,
      role: 'ADMIN',
      mustChangePassword: false
    })
  }

  login(input: LoginInput): Session {
    const typedUsername = input.username.trim()
    const user = this.findByUsername(normalizeUsername(input.username))

    if (!user) {
      // Unknown usernames still pay the scrypt cost (FR-AUTH-15).
      verifyAgainstDummy(input.password)
      this.audit.record({
        username: typedUsername,
        action: 'LOGIN_FAILED',
        details: { reason: 'UNKNOWN_USER' },
        createdAt: this.now().toISOString()
      })
      throw INVALID_CREDENTIALS()
    }

    if (Number(user.is_active) !== 1) {
      this.audit.record({
        userId: user.id,
        username: user.username,
        action: 'LOGIN_FAILED',
        details: { reason: 'INACTIVE' },
        createdAt: this.now().toISOString()
      })
      throw new AppError('FORBIDDEN', 'This account is deactivated. Ask an administrator.')
    }

    const now = this.now()
    const lockedUntil = user.locked_until ? Date.parse(user.locked_until) : Number.NaN
    if (Number.isFinite(lockedUntil) && lockedUntil > now.getTime()) {
      const retryAfterSeconds = Math.ceil((lockedUntil - now.getTime()) / 1000)
      this.audit.record({
        userId: user.id,
        username: user.username,
        action: 'LOGIN_LOCKED',
        details: { reason: 'LOCKED' },
        createdAt: now.toISOString()
      })
      throw new AppError(
        'AUTH_LOCKED',
        `Too many attempts. Try again in ${formatCountdown(retryAfterSeconds)}.`,
        undefined,
        retryAfterSeconds
      )
    }

    if (!verifyPassword(input.password, user.password_hash)) {
      const lockSeconds = this.registerFailure(user, now)
      if (lockSeconds !== null) {
        throw new AppError(
          'AUTH_LOCKED',
          `Too many attempts. Try again in ${formatCountdown(lockSeconds)}.`,
          undefined,
          lockSeconds
        )
      }
      throw INVALID_CREDENTIALS()
    }

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ?
           WHERE id = ?`
        )
        .run(now.toISOString(), user.id)
      this.audit.record({
        userId: user.id,
        username: user.username,
        action: 'LOGIN_SUCCESS',
        entity: 'user',
        entityId: user.id,
        createdAt: now.toISOString()
      })
    })

    return this.sessions.start({
      id: user.id,
      username: user.username,
      fullName: user.full_name,
      role: user.role,
      mustChangePassword: Number(user.must_change_password) === 1
    })
  }

  changePassword(input: ChangePasswordInput): Session {
    const session = this.sessions.require()
    const user = this.findById(session.user.id)
    if (!user) throw new AppError('AUTH_REQUIRED', 'Please sign in again.')

    const forced = Number(user.must_change_password) === 1 || session.mustChangePassword

    if (!forced) {
      const current = input.currentPassword ?? ''
      if (!current) {
        throw new AppError('VALIDATION_ERROR', 'Enter your current password.', {
          currentPassword: 'Enter your current password.'
        })
      }
      if (!verifyPassword(current, user.password_hash)) {
        throw new AppError('VALIDATION_ERROR', 'Current password is incorrect.', {
          currentPassword: 'Current password is incorrect.'
        })
      }
    }

    const policyError = validateNewPassword(input.newPassword, {
      minLength: this.minPasswordLength(),
      username: user.username,
      storeName: this.settings.get(SETTING_KEYS.storeName),
      ...(forced ? {} : { currentPassword: input.currentPassword })
    })
    if (policyError) {
      throw new AppError('VALIDATION_ERROR', policyError, { newPassword: policyError })
    }

    if (verifyPassword(input.newPassword, user.password_hash)) {
      const message = 'The new password must be different from the current one.'
      throw new AppError('VALIDATION_ERROR', message, { newPassword: message })
    }

    const timestamp = this.now().toISOString()
    const passwordHash = hashPassword(input.newPassword)

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?`
        )
        .run(passwordHash, timestamp, user.id)
      this.audit.record({
        userId: user.id,
        username: user.username,
        action: forced ? 'PASSWORD_CHANGED_FORCED' : 'PASSWORD_CHANGED',
        entity: 'user',
        entityId: user.id,
        createdAt: timestamp
      })
    })

    this.sessions.updateMustChangePassword(false)
    const updated = this.sessions.get()
    if (!updated) throw new AppError('AUTH_REQUIRED', 'Please sign in again.')
    return updated
  }

  /** Returns the lock duration in seconds when this failure triggered a lock. */
  private registerFailure(user: UserRow, now: Date): number | null {
    const attempts = Number(user.failed_attempts) + 1
    const limit = Math.max(1, this.settings.getInt(SETTING_KEYS.lockoutAttempts, 5))
    const lockSeconds = Math.max(1, this.settings.getInt(SETTING_KEYS.lockoutSeconds, 60))

    let lockedFor: number | null = null

    withTransaction(this.db, () => {
      if (attempts >= limit) {
        const until = new Date(now.getTime() + lockSeconds * 1000).toISOString()
        this.db
          .prepare('UPDATE users SET failed_attempts = 0, locked_until = ? WHERE id = ?')
          .run(until, user.id)
        this.audit.record({
          userId: user.id,
          username: user.username,
          action: 'LOGIN_LOCKED',
          details: { reason: 'TOO_MANY_FAILURES', lockSeconds },
          createdAt: now.toISOString()
        })
        lockedFor = lockSeconds
      } else {
        this.db
          .prepare('UPDATE users SET failed_attempts = ? WHERE id = ?')
          .run(attempts, user.id)
        this.audit.record({
          userId: user.id,
          username: user.username,
          action: 'LOGIN_FAILED',
          details: { reason: 'BAD_PASSWORD', attempts },
          createdAt: now.toISOString()
        })
      }
    })

    return lockedFor
  }

  private findByUsername(usernameNorm: string): UserRow | undefined {
    return this.db
      .prepare('SELECT * FROM users WHERE username_norm = ?')
      .get<UserRow>(usernameNorm)
  }

  private findById(id: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get<UserRow>(id)
  }
}
