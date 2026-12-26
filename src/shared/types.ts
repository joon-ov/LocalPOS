import type { DiscountType, InventoryMovementType, PaymentMethod, Role, SaleStatus } from './constants'
import type { Permission } from './permissions'
import type { ReceiptDTO, ReceiptExportResult, ReceiptVoid } from './receipt'
import type {
  CategoriesListInput,
  CategoryCreateInput,
  CategorySetActiveInput,
  CategoryUpdateInput,
  ChangePasswordInput,
  GroupCreateInput,
  GroupIdInput,
  GroupUpdateInput,
  GroupsListInput,
  ImagePickInput,
  InventoryAdjustInput,
  InventoryListInput,
  InventoryMovementsInput,
  LoginInput,
  ProductCreateInput,
  ProductIdInput,
  ProductSetActiveInput,
  ProductUpdateInput,
  ProductsListInput,
  ReceiptExportInput,
  ReceiptShowInFolderInput,
  ReportExportInput,
  ReportRangeInput,
  ReportTopProductsInput,
  ReportTimeseriesInput,
  SaleExportCsvInput,
  SaleFinalizeInput,
  SaleGetInput,
  SaleListInput,
  SaleVoidInput,
  SettingsUpdateInput,
  SetupInput,
  VariantCreateInput,
  VariantUpdateInput,
  UserCreateInput,
  UserListInput,
  UserResetPasswordInput,
  UserSetActiveInput,
  UserUpdateInput,
} from './schemas'
import type { AppErrorPayload } from './errors'
import type { StockState } from './products'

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
  /** Managed relative logo path, or '' when the default POS mark is shown. */
  storeLogoPath: string
}

export interface OnboardingStatus {
  needsSetup: boolean
}

/** R-12 update state machine (ADR-014). */
export type UpdateState =
  | 'unavailable'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'manual'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface UpdateProgress {
  percent: number
  transferred: number
  total: number
}

export interface UpdateStatus {
  state: UpdateState
  currentVersion: string
  availableVersion: string | null
  progress: UpdateProgress | null
  message: string | null
  releaseUrl: string
  canDownload: boolean
  canInstall: boolean
  checkedAt: string | null
}

/** Pushed from main whenever the update state changes. */
export type UpdateEvent = { type: 'status'; status: UpdateStatus }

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

// ------------------------------------------------------------
// M2 — catalog DTOs (feature 04 §7)
// ------------------------------------------------------------

export interface Category {
  id: string
  name: string
  sortOrder: number
  isActive: boolean
  /** All products in the category. */
  productCount: number
  /** Active products only; archive is blocked while this is above zero. */
  activeProductCount: number
  createdAt: string
  updatedAt: string
}

/** Full detail used by the Products screen and form (feature 04 §7). */
export interface Product {
  id: string
  name: string
  sku: string
  categoryId: string
  categoryName: string
  priceCentavos: number
  costCentavos: number
  imagePath: string | null
  thumbPath: string | null
  trackInventory: boolean
  stockQty: number
  lowStockThreshold: number
  isActive: boolean
  stockState: StockState
  createdAt: string
  updatedAt: string
  /** Present on variant rows (R-13); null on standalone products. */
  groupId?: string | null
  groupName?: string | null
  variantLabel?: string | null
  variantPosition?: number
}

/** Compact projection for the Sales grid (feature 04 §7). */
export interface ProductCard {
  id: string
  name: string
  sku: string
  priceCentavos: number
  categoryName: string
  imagePath: string | null
  thumbPath: string | null
  stockQty: number
  tracked: boolean
  stockState: StockState
  groupId?: string | null
  groupName?: string | null
  variantLabel?: string | null
}

/** Non-sellable group of sellable variant products (feature 13 §7). */
export interface ProductGroup {
  id: string
  name: string
  optionAxis: string
  categoryId: string
  categoryName: string
  imagePath: string | null
  thumbPath: string | null
  isActive: boolean
  variants: Product[]
  createdAt: string
  updatedAt: string
}

export interface ImportedImage {
  imagePath: string
  thumbPath: string
}

export type ImagePickResult = { cancelled: true } | ({ cancelled: false } & ImportedImage)

/** Store logo import has no product thumbnail. */
export type LogoPickResult = { cancelled: true } | { cancelled: false; imagePath: string }

// ------------------------------------------------------------
// M3 — inventory DTOs (feature 05 §7)
// ------------------------------------------------------------

export interface StockRow {
  productId: string
  name: string
  sku: string
  categoryId: string
  categoryName: string
  stockQty: number
  lowStockThreshold: number
  stockState: StockState
  costCentavos: number
  stockValueCentavos: number
  lastMovementAt: string | null
}

/** Summary over all active tracked products, independent of the list filters. */
export interface InventorySummary {
  totalStockValueCentavos: number
  lowStockCount: number
  outOfStockCount: number
}

export interface InventoryListResult {
  rows: StockRow[]
  summary: InventorySummary
}

export interface InventoryMovement {
  id: string
  productId: string
  productName: string
  type: InventoryMovementType
  quantityDelta: number
  stockBefore: number
  stockAfter: number
  reason: string | null
  userName: string | null
  createdAt: string
  referenceType: 'SALE' | 'MANUAL' | null
  referenceId: string | null
}

export interface InventoryMovementPage {
  rows: InventoryMovement[]
  total: number
  limit: number
  offset: number
}

export interface InventoryMismatch {
  productId: string
  name: string
  stockQty: number
  ledgerSum: number
}

export interface InventoryReconcileResult {
  checked: number
  mismatches: InventoryMismatch[]
}

export interface AdjustStockResult {
  movement: InventoryMovement
  stockQty: number
  stockState: StockState
}

// ------------------------------------------------------------
// M4 — sales DTOs (feature 03 §7)
// ------------------------------------------------------------

/** Store header for the live receipt preview. */
export interface SalesStoreProfile {
  name: string
  address: string
  contact: string
  tin: string
  logoPath: string
  receiptFooter: string
}

export interface SalesTaxConfig {
  enabled: boolean
  /** Basis points (1200 = 12%). */
  rateBp: number
  inclusive: boolean
}

/** Everything the Sales screen needs before it can price an order. */
export interface SalesContext {
  store: SalesStoreProfile
  tax: SalesTaxConfig
  /** Cashier cap as a percentage; null means unlimited (Manager/Admin). */
  discountCapPercent: number | null
}

export interface FinalizeSaleResult {
  saleId: string
  receiptNo: string
  subtotalCentavos: number
  discountCentavos: number
  taxCentavos: number
  totalCentavos: number
  itemCount: number
  changeCentavos: number | null
}

export interface SaleDetailItem {
  productId: string
  name: string
  sku: string
  quantity: number
  unitPriceCentavos: number
  lineTotalCentavos: number
  position: number
}

/**
 * Full sale record plus the receipt projection (feature 07 §7).
 * Item fields are immutable snapshots taken at finalize.
 */
export interface SaleDetail {
  id: string
  receiptNo: string
  status: SaleStatus
  createdAt: string
  cashierId: string
  cashierName: string
  subtotalCentavos: number
  discountType: DiscountType
  discountValue: number
  discountCentavos: number
  taxRateBp: number
  taxInclusive: boolean
  taxCentavos: number
  totalCentavos: number
  itemCount: number
  paymentMethod: PaymentMethod
  amountTenderedCentavos: number | null
  changeCentavos: number | null
  paymentReference: string | null
  void: ReceiptVoid | null
  items: SaleDetailItem[]
  receipt: ReceiptDTO
}

/** History list row (feature 08 §7). */
export interface SaleSummary {
  id: string
  receiptNo: string
  createdAt: string
  cashierId: string
  cashierName: string
  itemCount: number
  subtotalCentavos: number
  discountCentavos: number
  taxCentavos: number
  totalCentavos: number
  paymentMethod: PaymentMethod
  status: SaleStatus
  voidReason: string | null
  voidedByName: string | null
  voidedAt: string | null
}

export interface PagedResult<T> {
  rows: T[]
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export type SaleListResult = PagedResult<SaleSummary>

export interface SaleVoidResult {
  sale: SaleDetail
}

export interface CashierOption {
  id: string
  name: string
}

// ------------------------------------------------------------
// M8 — user management (feature 10)
// ------------------------------------------------------------

export interface UserListItem {
  id: string
  username: string
  fullName: string
  role: Role
  isActive: boolean
  mustChangePassword: boolean
  lastLoginAt: string | null
  createdAt: string
}

export interface PasswordResetResult {
  userId: string
  mustChangePassword: true
}

export interface UserCreateResult {
  user: UserListItem
}

// ------------------------------------------------------------
// M8 — settings / backup (feature 11)
// ------------------------------------------------------------

export interface StoreSettings {
  name: string
  address: string
  contact: string
  tin: string
  logoPath: string
  receiptFooter: string
}

export interface TaxSettings {
  enabled: boolean
  rateBp: number
  inclusive: boolean
}

export interface SecuritySettings {
  lockoutAttempts: number
  lockoutSeconds: number
  minPasswordLength: number
  idleLockMinutes: number
}

export interface PosSettings {
  maxCashierDiscountPercent: number
  lowStockThresholdDefault: number
}

export interface SettingsDTO {
  store: StoreSettings
  tax: TaxSettings
  pos: PosSettings
  security: SecuritySettings
}

export interface BackupManifest {
  appVersion: string
  schemaVersion: number
  createdAt: string
  dbFile: string
  dbSha256: string
  imagesCount: number
}

export interface BackupCreateResult {
  folderPath: string
  manifest: BackupManifest
}

export interface RestoreResult {
  restoredFrom: string
  preRestoreCopyPath: string
  restartRequired: true
}

export interface DiagnosticsDTO {
  appVersion: string
  schemaVersion: number
  sqliteVersion: string
  platform: string
  isPackaged: boolean
  dbPath: string
  userDataPath: string
  logPath: string
  dbSizeBytes: number
  imagesCount: number
  imagesBytes: number
  lastBackupAt: string | null
  now: string
}

// ------------------------------------------------------------
// M7 — dashboard and reports
// ------------------------------------------------------------

export interface DashboardRecentSale {
  id: string
  receiptNo: string
  createdAt: string
  cashierName: string
  itemCount: number
  totalCentavos: number
  paymentMethod: PaymentMethod
  status: SaleStatus
}

export interface DashboardLowStockItem {
  id: string
  name: string
  sku: string
  stockQty: number
  threshold: number
}

export interface DashboardDTO {
  scope: 'STORE' | 'SELF'
  day: string
  kpis: {
    grossSalesCentavos: number
    transactions: number
    averageSaleCentavos: number
    itemsSold: number
  }
  /** Omitted for CASHIER scope. */
  counts?: { lowStock: number; outOfStock: number }
  recent: DashboardRecentSale[]
  /** Omitted for CASHIER scope. */
  lowStock?: DashboardLowStockItem[]
}

export interface ReportRangeMeta {
  fromIso: string
  toIso: string
  fromDay: string
  toDay: string
  label: string
  bucket: 'hour' | 'day'
  dayCount: number
}

export interface SummaryReport {
  range: ReportRangeMeta
  grossCentavos: number
  netCentavos: number
  transactions: number
  averageCentavos: number
  itemsSold: number
  discountCentavos: number
  taxCentavos: number
  voidCount: number
  voidValueCentavos: number
}

export interface PaymentReportRow {
  method: PaymentMethod
  label: string
  count: number
  totalCentavos: number
  shareBp: number
}

export interface PaymentReport {
  range: ReportRangeMeta
  rows: PaymentReportRow[]
}

export interface ProductReportRow {
  productId: string
  name: string
  quantity: number
  revenueCentavos: number
  shareBp: number
}

export interface ProductReport {
  range: ReportRangeMeta
  rows: ProductReportRow[]
}

export interface CategoryReportRow {
  categoryId: string
  name: string
  revenueCentavos: number
  shareBp: number
}

export interface CategoryReport {
  range: ReportRangeMeta
  rows: CategoryReportRow[]
}

export interface TimePoint {
  bucketStartIso: string
  label: string
  totalCentavos: number
  transactions: number
}

export interface TimeSeriesReport {
  range: ReportRangeMeta
  rows: TimePoint[]
}

export interface CashierReportRow {
  userId: string
  name: string
  count: number
  grossCentavos: number
  averageCentavos: number
  itemsSold: number
  voidCount: number
}

export interface CashierReport {
  range: ReportRangeMeta
  rows: CashierReportRow[]
}

export interface InventoryReport {
  stockValueCentavos: number
  unitsOnHand: number
  lowStock: number
  outOfStock: number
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

  updatesStatus(): Promise<Result<UpdateStatus>>
  updatesCheck(): Promise<Result<UpdateStatus>>
  updatesDownload(): Promise<Result<UpdateStatus>>
  updatesInstall(): Promise<Result<OkResult>>
  updatesOpenRelease(): Promise<Result<OkResult>>
  /** Subscribe to update status changes. Returns an unsubscribe function. */
  onUpdateStatus(handler: (event: UpdateEvent) => void): () => void

  categoriesList(input: CategoriesListInput): Promise<Result<Category[]>>
  categoriesCreate(input: CategoryCreateInput): Promise<Result<Category>>
  categoriesUpdate(input: CategoryUpdateInput): Promise<Result<Category>>
  categoriesSetActive(input: CategorySetActiveInput): Promise<Result<Category>>

  productsList(input: ProductsListInput): Promise<Result<Product[]>>
  productsGet(input: ProductIdInput): Promise<Result<Product>>
  productsCreate(input: ProductCreateInput): Promise<Result<Product>>
  productsUpdate(input: ProductUpdateInput): Promise<Result<Product>>
  productsSetActive(input: ProductSetActiveInput): Promise<Result<Product>>
  productsDelete(input: ProductIdInput): Promise<Result<OkResult>>

  pickAndImportImage(input?: ImagePickInput): Promise<Result<ImagePickResult>>

  groupsList(input: GroupsListInput): Promise<Result<ProductGroup[]>>
  groupsGet(input: GroupIdInput): Promise<Result<ProductGroup>>
  groupsCreate(input: GroupCreateInput): Promise<Result<ProductGroup>>
  groupsUpdate(input: GroupUpdateInput): Promise<Result<ProductGroup>>
  groupsArchive(input: GroupIdInput): Promise<Result<ProductGroup>>
  groupsRestore(input: GroupIdInput): Promise<Result<ProductGroup>>
  groupsDelete(input: GroupIdInput): Promise<Result<OkResult>>
  variantCreate(input: VariantCreateInput): Promise<Result<Product>>
  variantUpdate(input: VariantUpdateInput): Promise<Result<Product>>
  variantArchive(input: ProductIdInput): Promise<Result<Product>>
  variantRestore(input: ProductIdInput): Promise<Result<Product>>

  inventoryList(input: InventoryListInput): Promise<Result<InventoryListResult>>
  inventoryMovements(input: InventoryMovementsInput): Promise<Result<InventoryMovementPage>>
  inventoryAdjust(input: InventoryAdjustInput): Promise<Result<AdjustStockResult>>
  inventoryReconcile(): Promise<Result<InventoryReconcileResult>>

  salesContext(): Promise<Result<SalesContext>>
  salesFinalize(input: SaleFinalizeInput): Promise<Result<FinalizeSaleResult>>
  salesGet(input: SaleGetInput): Promise<Result<SaleDetail>>
  salesList(input: SaleListInput): Promise<Result<SaleListResult>>
  salesCashiers(): Promise<Result<CashierOption[]>>
  salesVoid(input: SaleVoidInput): Promise<Result<SaleDetail>>
  salesExportCsv(input: SaleExportCsvInput): Promise<Result<ReceiptExportResult>>
  salesDashboard(): Promise<Result<DashboardDTO>>

  reportsSummary(input: ReportRangeInput): Promise<Result<SummaryReport>>
  reportsPayments(input: ReportRangeInput): Promise<Result<PaymentReport>>
  reportsTopProducts(input: ReportTopProductsInput): Promise<Result<ProductReport>>
  reportsCategories(input: ReportRangeInput): Promise<Result<CategoryReport>>
  reportsTimeseries(input: ReportTimeseriesInput): Promise<Result<TimeSeriesReport>>
  reportsCashiers(input: ReportRangeInput): Promise<Result<CashierReport>>
  reportsInventory(): Promise<Result<InventoryReport>>
  reportsExport(input: ReportExportInput): Promise<Result<ReceiptExportResult>>

  receiptExport(input: ReceiptExportInput): Promise<Result<ReceiptExportResult>>
  receiptShowInFolder(input: ReceiptShowInFolderInput): Promise<Result<OkResult>>

  usersList(input: UserListInput): Promise<Result<UserListItem[]>>
  usersCreate(input: UserCreateInput): Promise<Result<UserCreateResult>>
  usersUpdate(input: UserUpdateInput): Promise<Result<UserListItem>>
  usersResetPassword(input: UserResetPasswordInput): Promise<Result<PasswordResetResult>>
  usersSetActive(input: UserSetActiveInput): Promise<Result<UserListItem>>

  settingsGet(): Promise<Result<SettingsDTO>>
  settingsUpdate(input: SettingsUpdateInput): Promise<Result<SettingsDTO>>
  settingsPickLogo(): Promise<Result<LogoPickResult>>
  settingsBackupCreate(): Promise<Result<BackupCreateResult>>
  settingsRestore(): Promise<Result<RestoreResult>>
  settingsDiagnostics(): Promise<Result<DiagnosticsDTO>>
  settingsReconcileInventory(): Promise<Result<InventoryReconcileResult>>
}
