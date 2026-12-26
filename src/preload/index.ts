import { contextBridge, ipcRenderer } from 'electron'
import type {
  AdjustStockResult,
  AppInfo,
  Category,
  FinalizeSaleResult,
  ImagePickResult,
  ProductGroup,
  InventoryListResult,
  InventoryMovementPage,
  InventoryReconcileResult,
  OkResult,
  OnboardingStatus,
  PosApi,
  Product,
  Result,
  SaleDetail,
  SalesContext,
  Session,
  SessionEvent,
  UpdateEvent,
  UpdateStatus,
} from '../shared/types'
import type { ReceiptExportResult } from '../shared/receipt'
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
  SaleExportCsvInput,
  SaleFinalizeInput,
  SaleGetInput,
  SaleListInput,
  SaleVoidInput,
  SetupInput,
  VariantCreateInput,
  VariantUpdateInput,
} from '../shared/schemas'

/**
 * The only bridge to the main process (architecture §2).
 * One function per IPC channel; no logic beyond marshalling.
 * The renderer never receives the raw IPC event object.
 */
const api: PosApi = {
  appInfo: (): Promise<Result<AppInfo>> => ipcRenderer.invoke('app.info'),
  onboardingStatus: (): Promise<Result<OnboardingStatus>> =>
    ipcRenderer.invoke('onboarding.status'),
  createAdmin: (input: SetupInput): Promise<Result<Session>> =>
    ipcRenderer.invoke('onboarding.createAdmin', input),
  login: (input: LoginInput): Promise<Result<Session>> => ipcRenderer.invoke('auth.login', input),
  logout: (): Promise<Result<OkResult>> => ipcRenderer.invoke('auth.logout'),
  session: (): Promise<Result<Session | null>> => ipcRenderer.invoke('auth.session'),
  changePassword: (input: ChangePasswordInput): Promise<Result<Session>> =>
    ipcRenderer.invoke('auth.changePassword', input),
  lock: (): Promise<Result<OkResult>> => ipcRenderer.invoke('auth.lock'),
  onSessionEvent: (handler: (event: SessionEvent) => void): (() => void) => {
    const listener = (_event: unknown, payload: SessionEvent): void => handler(payload)
    ipcRenderer.on('session.event', listener)
    return () => {
      ipcRenderer.removeListener('session.event', listener)
    }
  },
  updatesStatus: (): Promise<Result<UpdateStatus>> => ipcRenderer.invoke('updates.status'),
  updatesCheck: (): Promise<Result<UpdateStatus>> => ipcRenderer.invoke('updates.check'),
  updatesDownload: (): Promise<Result<UpdateStatus>> => ipcRenderer.invoke('updates.download'),
  updatesInstall: (): Promise<Result<OkResult>> => ipcRenderer.invoke('updates.install'),
  updatesOpenRelease: (): Promise<Result<OkResult>> => ipcRenderer.invoke('updates.openRelease'),
  onUpdateStatus: (handler: (event: UpdateEvent) => void): (() => void) => {
    const listener = (_event: unknown, payload: UpdateEvent): void => handler(payload)
    ipcRenderer.on('updates.status', listener)
    return () => {
      ipcRenderer.removeListener('updates.status', listener)
    }
  },
  categoriesList: (input: CategoriesListInput): Promise<Result<Category[]>> =>
    ipcRenderer.invoke('categories.list', input),
  categoriesCreate: (input: CategoryCreateInput): Promise<Result<Category>> =>
    ipcRenderer.invoke('categories.create', input),
  categoriesUpdate: (input: CategoryUpdateInput): Promise<Result<Category>> =>
    ipcRenderer.invoke('categories.update', input),
  categoriesSetActive: (input: CategorySetActiveInput): Promise<Result<Category>> =>
    ipcRenderer.invoke('categories.setActive', input),
  productsList: (input: ProductsListInput): Promise<Result<Product[]>> =>
    ipcRenderer.invoke('products.list', input),
  productsGet: (input: ProductIdInput): Promise<Result<Product>> =>
    ipcRenderer.invoke('products.get', input),
  productsCreate: (input: ProductCreateInput): Promise<Result<Product>> =>
    ipcRenderer.invoke('products.create', input),
  productsUpdate: (input: ProductUpdateInput): Promise<Result<Product>> =>
    ipcRenderer.invoke('products.update', input),
  productsSetActive: (input: ProductSetActiveInput): Promise<Result<Product>> =>
    ipcRenderer.invoke('products.setActive', input),
  productsDelete: (input: ProductIdInput): Promise<Result<OkResult>> =>
    ipcRenderer.invoke('products.delete', input),
  pickAndImportImage: (input?: ImagePickInput): Promise<Result<ImagePickResult>> =>
    ipcRenderer.invoke('images.pickAndImport', input),
  groupsList: (input: GroupsListInput): Promise<Result<ProductGroup[]>> =>
    ipcRenderer.invoke('groups.list', input),
  groupsGet: (input: GroupIdInput): Promise<Result<ProductGroup>> =>
    ipcRenderer.invoke('groups.get', input),
  groupsCreate: (input: GroupCreateInput): Promise<Result<ProductGroup>> =>
    ipcRenderer.invoke('groups.create', input),
  groupsUpdate: (input: GroupUpdateInput): Promise<Result<ProductGroup>> =>
    ipcRenderer.invoke('groups.update', input),
  groupsArchive: (input: GroupIdInput): Promise<Result<ProductGroup>> =>
    ipcRenderer.invoke('groups.archive', input),
  groupsRestore: (input: GroupIdInput): Promise<Result<ProductGroup>> =>
    ipcRenderer.invoke('groups.restore', input),
  groupsDelete: (input: GroupIdInput): Promise<Result<OkResult>> =>
    ipcRenderer.invoke('groups.delete', input),
  variantCreate: (input: VariantCreateInput): Promise<Result<Product>> =>
    ipcRenderer.invoke('variant.create', input),
  variantUpdate: (input: VariantUpdateInput): Promise<Result<Product>> =>
    ipcRenderer.invoke('variant.update', input),
  variantArchive: (input: ProductIdInput): Promise<Result<Product>> =>
    ipcRenderer.invoke('variant.archive', input),
  variantRestore: (input: ProductIdInput): Promise<Result<Product>> =>
    ipcRenderer.invoke('variant.restore', input),
  inventoryList: (input: InventoryListInput): Promise<Result<InventoryListResult>> =>
    ipcRenderer.invoke('inventory.list', input),
  inventoryMovements: (input: InventoryMovementsInput): Promise<Result<InventoryMovementPage>> =>
    ipcRenderer.invoke('inventory.movements', input),
  inventoryAdjust: (input: InventoryAdjustInput): Promise<Result<AdjustStockResult>> =>
    ipcRenderer.invoke('inventory.adjust', input),
  inventoryReconcile: (): Promise<Result<InventoryReconcileResult>> =>
    ipcRenderer.invoke('inventory.reconcile'),
  salesContext: (): Promise<Result<SalesContext>> => ipcRenderer.invoke('sales.context'),
  salesFinalize: (input: SaleFinalizeInput): Promise<Result<FinalizeSaleResult>> =>
    ipcRenderer.invoke('sales.finalize', input),
  salesGet: (input: SaleGetInput): Promise<Result<SaleDetail>> =>
    ipcRenderer.invoke('sales.get', input),
  salesList: (input: SaleListInput) => ipcRenderer.invoke('sales.list', input),
  salesCashiers: () => ipcRenderer.invoke('sales.cashiers'),
  salesVoid: (input: SaleVoidInput) => ipcRenderer.invoke('sales.void', input),
  salesExportCsv: (input: SaleExportCsvInput) => ipcRenderer.invoke('sales.exportCsv', input),
  salesDashboard: () => ipcRenderer.invoke('sales.dashboard'),

  reportsSummary: (input: unknown) => ipcRenderer.invoke('reports.summary', input),
  reportsPayments: (input: unknown) => ipcRenderer.invoke('reports.payments', input),
  reportsTopProducts: (input: unknown) => ipcRenderer.invoke('reports.topProducts', input),
  reportsCategories: (input: unknown) => ipcRenderer.invoke('reports.categories', input),
  reportsTimeseries: (input: unknown) => ipcRenderer.invoke('reports.timeseries', input),
  reportsCashiers: (input: unknown) => ipcRenderer.invoke('reports.cashiers', input),
  reportsInventory: () => ipcRenderer.invoke('reports.inventory'),
  reportsExport: (input: unknown) => ipcRenderer.invoke('reports.export', input),

  receiptExport: (input: ReceiptExportInput): Promise<Result<ReceiptExportResult>> =>
    ipcRenderer.invoke('receipt.export', input),
  receiptShowInFolder: (input: ReceiptShowInFolderInput): Promise<Result<OkResult>> =>
    ipcRenderer.invoke('receipt.showInFolder', input),

  usersList: (input) => ipcRenderer.invoke('users.list', input),
  usersCreate: (input) => ipcRenderer.invoke('users.create', input),
  usersUpdate: (input) => ipcRenderer.invoke('users.update', input),
  usersResetPassword: (input) => ipcRenderer.invoke('users.resetPassword', input),
  usersSetActive: (input) => ipcRenderer.invoke('users.setActive', input),

  settingsGet: () => ipcRenderer.invoke('settings.get'),
  settingsUpdate: (input) => ipcRenderer.invoke('settings.update', input),
  settingsPickLogo: () => ipcRenderer.invoke('settings.pickLogo'),
  settingsBackupCreate: () => ipcRenderer.invoke('settings.backupCreate'),
  settingsRestore: () => ipcRenderer.invoke('settings.restore'),
  settingsDiagnostics: () => ipcRenderer.invoke('settings.diagnostics'),
  settingsReconcileInventory: () => ipcRenderer.invoke('settings.reconcileInventory'),
}

contextBridge.exposeInMainWorld('pos', Object.freeze(api))
