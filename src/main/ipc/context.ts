import type { AuthService } from '../services/auth.service'
import type { AuditService } from '../services/audit.service'
import type { DatabasePort } from '../db/port'
import type { Logger } from '../logger'
import type { SessionService } from '../services/session.service'
import type { SettingsService } from '../services/settings.service'

/** Everything a handler may use. Built once at startup. */
export interface IpcContext {
  db: DatabasePort
  settings: SettingsService
  sessions: SessionService
  auth: AuthService
  audit: AuditService
  logger: Logger
  /** Exact URL prefixes accepted as the renderer frame (dev server or file://). */
  trustedOrigins: string[]
  appVersion: string
  dbPath: string
  isPackaged: boolean
  platform: string
}
