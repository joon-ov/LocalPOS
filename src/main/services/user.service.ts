import { randomUUID } from 'node:crypto'
import { SETTING_KEYS } from '../../shared/constants'
import type { Role } from '../../shared/constants'
import { AppError } from '../../shared/errors'
import { normalizeUsername, validateNewPassword } from '../../shared/password-policy'
import type {
  UserCreateInput,
  UserListInput,
  UserResetPasswordInput,
  UserSetActiveInput,
  UserUpdateInput,
} from '../../shared/schemas'
import type { PasswordResetResult, UserCreateResult, UserListItem } from '../../shared/types'
import type { DatabasePort } from '../db/port'
import { withTransaction } from '../db/transaction'
import type { Actor } from './actor'
import type { AuditService } from './audit.service'
import { hashPassword } from './password'
import type { SettingsService } from './settings.service'

interface UserRow {
  id: string
  username: string
  username_norm: string
  full_name: string
  role: Role
  must_change_password: number
  is_active: number
  last_login_at: string | null
  created_at: string
}

function toUser(row: UserRow): UserListItem {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    isActive: Number(row.is_active) === 1,
    mustChangePassword: Number(row.must_change_password) === 1,
    lastLoginAt: row.last_login_at ?? null,
    createdAt: row.created_at,
  }
}

const SELECT_USER = `
  SELECT id, username, username_norm, full_name, role, must_change_password, is_active, last_login_at, created_at
    FROM users
`

export class UserService {
  constructor(
    private readonly db: DatabasePort,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  list(input: UserListInput): UserListItem[] {
    const where: string[] = []
    const params: Array<string | number> = []
    const q = input.query.trim().toLowerCase()
    if (q) {
      where.push('(lower(u.full_name) LIKE ? ESCAPE \'\\\' OR u.username_norm LIKE ? ESCAPE \'\\\')')
      const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`
      params.push(like, like)
    }
    if (input.role !== 'ALL') {
      where.push('u.role = ?')
      params.push(input.role)
    }
    if (input.status === 'ACTIVE') where.push('u.is_active = 1')
    if (input.status === 'INACTIVE') where.push('u.is_active = 0')

    const sql = `${SELECT_USER.replace('FROM users', 'FROM users u')}
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.is_active DESC, u.full_name COLLATE NOCASE ASC, u.username COLLATE NOCASE ASC`
    return this.db.prepare(sql).all<UserRow>(...params).map(toUser)
  }

  getById(userId: string): UserListItem {
    const row = this.db.prepare(`${SELECT_USER} WHERE id = ?`).get<UserRow>(userId)
    if (!row) throw new AppError('NOT_FOUND', 'That user no longer exists.')
    return toUser(row)
  }

  create(input: UserCreateInput, actor: Actor): UserCreateResult {
    const usernameNorm = normalizeUsername(input.username)
    this.assertPassword(input.password, input.username)

    const nowIso = this.now().toISOString()
    const user: UserListItem = withTransaction(this.db, () => {
      const existing = this.db
        .prepare('SELECT id FROM users WHERE username_norm = ?')
        .get<{ id: string }>(usernameNorm)
      if (existing) {
        throw new AppError('CONFLICT', 'That username is already in use.', { username: 'That username is already in use.' })
      }

      const id = randomUUID()
      const passwordHash = hashPassword(input.password)
      this.db
        .prepare(
          `INSERT INTO users (id, username, username_norm, full_name, role, password_hash, must_change_password, is_active, failed_attempts, locked_until, last_login_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, NULL, NULL, ?, ?)`,
        )
        .run(id, input.username.trim(), usernameNorm, input.fullName.trim(), input.role, passwordHash, nowIso, nowIso)

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'USER_CREATED',
        entity: 'USER',
        entityId: id,
        details: { username: input.username.trim(), role: input.role },
        createdAt: nowIso,
      })

      const row = this.db.prepare(`${SELECT_USER} WHERE id = ?`).get<UserRow>(id)
      if (!row) throw new AppError('DB_ERROR', 'The change was not saved.')
      return toUser(row)
    })

    return { user }
  }

  update(input: UserUpdateInput, actor: Actor): UserListItem {
    const nowIso = this.now().toISOString()
    return withTransaction(this.db, () => {
      const row = this.db.prepare(`${SELECT_USER} WHERE id = ?`).get<UserRow>(input.userId)
      if (!row) throw new AppError('NOT_FOUND', 'That user no longer exists.')

      if (input.userId === actor.id && input.role !== row.role && row.role === 'ADMIN') {
        // demoting self
        this.assertNotRemovingOwnAdmin(row, actor.id, input.role, Number(row.is_active) === 1)
      }
      if (row.role === 'ADMIN' && input.role !== 'ADMIN' && Number(row.is_active) === 1) {
        this.assertAnotherActiveAdminExists(row.id)
      }

      this.db
        .prepare('UPDATE users SET full_name = ?, role = ?, updated_at = ? WHERE id = ?')
        .run(input.fullName.trim(), input.role, nowIso, input.userId)

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'USER_UPDATED',
        entity: 'USER',
        entityId: input.userId,
        details: {
          before: { fullName: row.full_name, role: row.role },
          after: { fullName: input.fullName.trim(), role: input.role },
        },
        createdAt: nowIso,
      })

      const updated = this.db.prepare(`${SELECT_USER} WHERE id = ?`).get<UserRow>(input.userId)
      if (!updated) throw new AppError('NOT_FOUND', 'That user no longer exists.')
      return toUser(updated)
    })
  }

  resetPassword(input: UserResetPasswordInput, actor: Actor): PasswordResetResult {
    const nowIso = this.now().toISOString()
    return withTransaction(this.db, () => {
      const row = this.db
        .prepare(`SELECT id, username, role, is_active FROM users WHERE id = ?`)
        .get<{ id: string; username: string; role: Role; is_active: number }>(input.userId)
      if (!row) throw new AppError('NOT_FOUND', 'That user no longer exists.')

      this.assertPassword(input.password, row.username)
      const passwordHash = hashPassword(input.password)
      this.db
        .prepare(
          `UPDATE users
              SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL, updated_at = ?
            WHERE id = ?`,
        )
        .run(passwordHash, nowIso, input.userId)

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'USER_PASSWORD_RESET',
        entity: 'USER',
        entityId: input.userId,
        details: { targetUsername: row.username },
        createdAt: nowIso,
      })

      return { userId: input.userId, mustChangePassword: true }
    })
  }

  setActive(input: UserSetActiveInput, actor: Actor): UserListItem {
    const nowIso = this.now().toISOString()
    return withTransaction(this.db, () => {
      const row = this.db.prepare(`${SELECT_USER} WHERE id = ?`).get<UserRow>(input.userId)
      if (!row) throw new AppError('NOT_FOUND', 'That user no longer exists.')

      const nextActive = input.isActive
      const currentlyActive = Number(row.is_active) === 1
      if (currentlyActive === nextActive) return toUser(row)

      if (!nextActive) {
        if (row.id === actor.id) {
          throw new AppError('FORBIDDEN', 'You cannot remove your own administrator access.')
        }
        if (row.role === 'ADMIN' && currentlyActive) {
          this.assertAnotherActiveAdminExists(row.id)
        }
      }

      this.db
        .prepare('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?')
        .run(nextActive ? 1 : 0, nowIso, input.userId)

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: nextActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        entity: 'USER',
        entityId: input.userId,
        details: { targetUsername: row.username, role: row.role },
        createdAt: nowIso,
      })

      const updated = this.db.prepare(`${SELECT_USER} WHERE id = ?`).get<UserRow>(input.userId)
      if (!updated) throw new AppError('NOT_FOUND', 'That user no longer exists.')
      return toUser(updated)
    })
  }

  private assertPassword(password: string, username: string): void {
    const err = validateNewPassword(password, {
      minLength: this.settings.getInt(SETTING_KEYS.minPasswordLength, 8),
      username,
      storeName: this.settings.get(SETTING_KEYS.storeName),
    })
    if (err) throw new AppError('VALIDATION_ERROR', err, { password: err })
  }

  private assertAnotherActiveAdminExists(excludeUserId: string): void {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN' AND is_active = 1 AND id <> ?`)
      .get<{ n: number | bigint }>(excludeUserId)
    if (Number(row?.n ?? 0) < 1) {
      throw new AppError('CONFLICT', 'At least one active administrator is required.')
    }
  }

  private assertNotRemovingOwnAdmin(
    row: UserRow,
    actorId: string,
    nextRole: Role,
    nextActive: boolean,
  ): void {
    const isSelf = row.id === actorId
    const wasActiveAdmin = row.role === 'ADMIN' && Number(row.is_active) === 1
    const remainsActiveAdmin = nextRole === 'ADMIN' && nextActive
    if (isSelf && wasActiveAdmin && !remainsActiveAdmin) {
      throw new AppError('FORBIDDEN', 'You cannot remove your own administrator access.')
    }
  }
}
