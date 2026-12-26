import type { LogoPickResult } from '../../shared/types'
import type { AuthService } from '../services/auth.service'
import type { AuditService } from '../services/audit.service'
import type { BackupService } from '../services/backup.service'
import type { CategoryService } from '../services/category.service'
import type { DatabasePort } from '../db/port'
import type { ProductGroupService } from '../services/group.service'
import type { ImageService } from '../services/image.service'
import type { InventoryService } from '../services/inventory.service'
import type { Logger } from '../logger'
import type { ProductService } from '../services/product.service'
import type { ReceiptExportService } from '../services/receipt.service'
import type { ReportExportService } from '../services/report-export.service'
import type { ReportService } from '../services/report.service'
import type { SalesCsvExportService } from '../services/sales-export.service'
import type { SaleService } from '../services/sale.service'
import type { SessionService } from '../services/session.service'
import type { SettingsService } from '../services/settings.service'
import type { UpdateService } from '../services/update.service'
import type { UserService } from '../services/user.service'

/** Everything a handler may use. Built once at startup. */
export interface IpcContext {
  db: DatabasePort
  settings: SettingsService
  sessions: SessionService
  auth: AuthService
  audit: AuditService
  categories: CategoryService
  products: ProductService
  groups: ProductGroupService
  images: ImageService
  inventory: InventoryService
  sales: SaleService
  salesExport: SalesCsvExportService
  reports: ReportService
  reportExport: ReportExportService
  receipts: ReceiptExportService
  users: UserService
  backup: BackupService
  updates: UpdateService
  logger: Logger
  /** Exact URL prefixes accepted as the renderer frame (dev server or file://). */
  trustedOrigins: string[]
  appVersion: string
  dbPath: string
  isPackaged: boolean
  platform: string
  userDataPath: string
  logPath: string
  /** Native pickers used by M8 settings flows. */
  pickLogo: () => Promise<LogoPickResult>
  pickBackupDestination: () => Promise<string | null>
  pickRestoreFolder: () => Promise<string | null>
}
