import type { ErrorCode } from '@shared/errors'
import type { Result } from '@shared/types'
import { useSessionStore } from '../stores/session.store'

/** Thrown by every wrapper call so screens can react to `code`/`fields`. */
export class ApiError extends Error {
  readonly code: ErrorCode
  readonly fields?: Record<string, string>
  readonly retryAfterSeconds?: number
  readonly ref?: string

  constructor(payload: {
    code: ErrorCode
    message: string
    fields?: Record<string, string>
    retryAfterSeconds?: number
    ref?: string
  }) {
    super(payload.message)
    this.name = 'ApiError'
    this.code = payload.code
    this.fields = payload.fields
    this.retryAfterSeconds = payload.retryAfterSeconds
    this.ref = payload.ref
  }
}

export function isBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.pos !== 'undefined'
}

/**
 * Unwraps the `Result` envelope. An expired session is surfaced by signing the
 * renderer out locally, mirroring FR-AUTH-09. Everything else throws ApiError.
 */
async function call<T>(invoke: () => Promise<Result<T>>): Promise<T> {
  const result = await invoke()
  if (result.ok) return result.data

  const error = new ApiError(result.error)
  if (error.code === 'AUTH_REQUIRED') {
    useSessionStore.getState().expire('Your session ended. Please sign in again.')
  }
  throw error
}

export const api = {
  appInfo: () => call(() => window.pos.appInfo()),
  onboardingStatus: () => call(() => window.pos.onboardingStatus()),
  createAdmin: (input: Parameters<typeof window.pos.createAdmin>[0]) =>
    call(() => window.pos.createAdmin(input)),
  login: (input: Parameters<typeof window.pos.login>[0]) => call(() => window.pos.login(input)),
  logout: () => call(() => window.pos.logout()),
  session: () => call(() => window.pos.session()),
  changePassword: (input: Parameters<typeof window.pos.changePassword>[0]) =>
    call(() => window.pos.changePassword(input)),
  lock: () => call(() => window.pos.lock()),
  onSessionEvent: (handler: Parameters<typeof window.pos.onSessionEvent>[0]) =>
    window.pos.onSessionEvent(handler),
}
