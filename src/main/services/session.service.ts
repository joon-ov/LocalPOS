import { SETTING_KEYS } from '../../shared/constants'
import type { Role } from '../../shared/constants'
import { AppError } from '../../shared/errors'
import { permissionsForRole } from '../../shared/permissions'
import { IDLE_CHECK_INTERVAL_MS, idleLockMs, isIdleExpired } from '../../shared/session'
import type { Session, SessionEvent } from '../../shared/types'
import type { SettingsService } from './settings.service'

/**
 * In-memory session (architecture §9). Never persisted: closing the app always
 * requires a fresh login. One active session per workstation.
 */
export interface SessionStartInput {
  id: string
  username: string
  fullName: string
  role: Role
  mustChangePassword: boolean
}

interface InternalSession extends SessionStartInput {
  loginAt: string
  lastActivityAt: number
}

export class SessionService {
  private current: InternalSession | null = null
  private timer: NodeJS.Timeout | null = null

  constructor(
    private readonly settings: SettingsService,
    private readonly onEnded: (event: SessionEvent) => void = () => {},
    private readonly now: () => number = () => Date.now()
  ) {}

  /** Test-only override so idle-lock E2E can run in seconds, not minutes. */
  get idleTimeoutMs(): number {
    const override = process.env.POS_IDLE_LOCK_MINUTES
    if (override !== undefined && override.trim() !== '') {
      const minutes = Number.parseFloat(override)
      if (Number.isFinite(minutes) && minutes > 0) return idleLockMs(minutes)
    }
    const configured = this.settings.getInt(SETTING_KEYS.idleLockMinutes, 15)
    return idleLockMs(configured > 0 ? configured : 15)
  }

  isExpired(): boolean {
    if (!this.current) return false
    return isIdleExpired(this.current.lastActivityAt, this.now(), this.idleTimeoutMs)
  }

  start(input: SessionStartInput): Session {
    const timestamp = this.now()
    this.current = {
      ...input,
      loginAt: new Date(timestamp).toISOString(),
      lastActivityAt: timestamp
    }
    return this.toDto(this.current)
  }

  get(): Session | null {
    if (this.current && this.isExpired()) {
      this.expire()
    }
    return this.current ? this.toDto(this.current) : null
  }

  require(): Session {
    const session = this.get()
    if (!session) {
      throw new AppError('AUTH_REQUIRED', 'Please sign in again.')
    }
    return session
  }

  /** Refresh idle activity after a successful authenticated call. */
  touch(): void {
    if (this.current) this.current.lastActivityAt = this.now()
  }

  updateMustChangePassword(value: boolean): void {
    if (this.current) this.current.mustChangePassword = value
  }

  clear(): void {
    this.current = null
  }

  /** Called by the idle timer and by explicit lock/logout. */
  lock(reason: 'IDLE' | 'MANUAL'): void {
    if (!this.current) return
    this.current = null
    this.onEnded({ type: 'LOCKED', reason })
  }

  end(reason: 'LOGOUT' | 'DISABLED'): void {
    if (!this.current) return
    this.current = null
    this.onEnded({ type: 'ENDED', reason })
  }

  private expire(): void {
    this.current = null
    this.onEnded({ type: 'LOCKED', reason: 'IDLE' })
  }

  /** Returns true when it just expired the session. */
  checkIdle(): boolean {
    if (!this.isExpired()) return false
    this.expire()
    return true
  }

  startIdleTimer(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      this.checkIdle()
    }, IDLE_CHECK_INTERVAL_MS)
    this.timer.unref?.()
  }

  stopIdleTimer(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
  }

  private toDto(session: InternalSession): Session {
    return {
      user: {
        id: session.id,
        username: session.username,
        fullName: session.fullName,
        role: session.role
      },
      permissions: permissionsForRole(session.role),
      mustChangePassword: session.mustChangePassword,
      loginAt: session.loginAt
    }
  }
}
