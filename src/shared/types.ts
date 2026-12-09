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

export interface PosApi {
  appInfo(): Promise<Result<AppInfo>>
  onboardingStatus(): Promise<Result<OnboardingStatus>>
}
