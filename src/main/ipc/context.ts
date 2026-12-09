import type { DatabasePort } from '../db/port'
import type { Logger } from '../logger'
import type { SettingsService } from '../services/settings.service'

/** Everything a handler may use. Built once at startup. */
export interface IpcContext {
  db: DatabasePort
  settings: SettingsService
  logger: Logger
  /** Exact URL prefixes accepted as the renderer frame (dev server or file://). */
  trustedOrigins: string[]
  appVersion: string
  dbPath: string
  isPackaged: boolean
  platform: string
}
