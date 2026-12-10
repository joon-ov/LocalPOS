import type { Role } from './constants'
import type { Permission } from './permissions'
import type { ChangePasswordInput, LoginInput, SetupInput } from './schemas'
import type { AppErrorPayload } from './errors'

/** Uniform IPC envelope (architecture §4.1). Nothing throws across the boundary. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: AppErrorPayload }

export interface AppInfo {
  appName: string
  appVersion: string
  schemaVersion: number
  sqliteVersion: string
  dbPath: string
  platform: string
  isPackaged: boolean
  storeName: string
}

export interface OnboardingStatus {
  needsSetup: boolean
}

export interface SessionUser {
  id: string
  username: string
  fullName: string
  role: Role
}

/** Renderer-facing session. Never contains a hash, salt or password. */
export interface Session {
  user: SessionUser
  permissions: Permission[]
  mustChangePassword: boolean
  loginAt: string
}

/** Pushed from main when a session ends without a renderer action. */
export type SessionEvent =
  | { type: 'LOCKED'; reason: 'IDLE' | 'MANUAL' }
  | { type: 'ENDED'; reason: 'LOGOUT' | 'DISABLED' }

export interface OkResult {
  ok: true
}

export interface PosApi {
  appInfo(): Promise<Result<AppInfo>>
  onboardingStatus(): Promise<Result<OnboardingStatus>>
  createAdmin(input: SetupInput): Promise<Result<Session>>
  login(input: LoginInput): Promise<Result<Session>>
  logout(): Promise<Result<OkResult>>
  session(): Promise<Result<Session | null>>
  changePassword(input: ChangePasswordInput): Promise<Result<Session>>
  lock(): Promise<Result<OkResult>>
  /** Subscribe to forced session endings. Returns an unsubscribe function. */
  onSessionEvent(handler: (event: SessionEvent) => void): () => void
}
