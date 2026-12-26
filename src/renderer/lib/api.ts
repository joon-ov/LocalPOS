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
  updatesStatus: () => call(() => window.pos.updatesStatus()),
  updatesCheck: () => call(() => window.pos.updatesCheck()),
  updatesDownload: () => call(() => window.pos.updatesDownload()),
  updatesInstall: () => call(() => window.pos.updatesInstall()),
  updatesOpenRelease: () => call(() => window.pos.updatesOpenRelease()),
  onUpdateStatus: (handler: Parameters<typeof window.pos.onUpdateStatus>[0]) =>
    window.pos.onUpdateStatus(handler),

  categoriesList: (input: Parameters<typeof window.pos.categoriesList>[0]) =>
    call(() => window.pos.categoriesList(input)),
  categoriesCreate: (input: Parameters<typeof window.pos.categoriesCreate>[0]) =>
    call(() => window.pos.categoriesCreate(input)),
  categoriesUpdate: (input: Parameters<typeof window.pos.categoriesUpdate>[0]) =>
    call(() => window.pos.categoriesUpdate(input)),
  categoriesSetActive: (input: Parameters<typeof window.pos.categoriesSetActive>[0]) =>
    call(() => window.pos.categoriesSetActive(input)),

  productsList: (input: Parameters<typeof window.pos.productsList>[0]) =>
    call(() => window.pos.productsList(input)),
  productsGet: (input: Parameters<typeof window.pos.productsGet>[0]) =>
    call(() => window.pos.productsGet(input)),
  productsCreate: (input: Parameters<typeof window.pos.productsCreate>[0]) =>
    call(() => window.pos.productsCreate(input)),
  productsUpdate: (input: Parameters<typeof window.pos.productsUpdate>[0]) =>
    call(() => window.pos.productsUpdate(input)),
  productsSetActive: (input: Parameters<typeof window.pos.productsSetActive>[0]) =>
    call(() => window.pos.productsSetActive(input)),
  productsDelete: (input: Parameters<typeof window.pos.productsDelete>[0]) =>
    call(() => window.pos.productsDelete(input)),

  pickAndImportImage: (input?: Parameters<typeof window.pos.pickAndImportImage>[0]) =>
    call(() => window.pos.pickAndImportImage(input)),

  groupsList: (input: Parameters<typeof window.pos.groupsList>[0]) =>
    call(() => window.pos.groupsList(input)),
  groupsGet: (input: Parameters<typeof window.pos.groupsGet>[0]) =>
    call(() => window.pos.groupsGet(input)),
  groupsCreate: (input: Parameters<typeof window.pos.groupsCreate>[0]) =>
    call(() => window.pos.groupsCreate(input)),
  groupsUpdate: (input: Parameters<typeof window.pos.groupsUpdate>[0]) =>
    call(() => window.pos.groupsUpdate(input)),
  groupsArchive: (input: Parameters<typeof window.pos.groupsArchive>[0]) =>
    call(() => window.pos.groupsArchive(input)),
  groupsRestore: (input: Parameters<typeof window.pos.groupsRestore>[0]) =>
    call(() => window.pos.groupsRestore(input)),
  groupsDelete: (input: Parameters<typeof window.pos.groupsDelete>[0]) =>
    call(() => window.pos.groupsDelete(input)),
  variantCreate: (input: Parameters<typeof window.pos.variantCreate>[0]) =>
    call(() => window.pos.variantCreate(input)),
  variantUpdate: (input: Parameters<typeof window.pos.variantUpdate>[0]) =>
    call(() => window.pos.variantUpdate(input)),
  variantArchive: (input: Parameters<typeof window.pos.variantArchive>[0]) =>
    call(() => window.pos.variantArchive(input)),
  variantRestore: (input: Parameters<typeof window.pos.variantRestore>[0]) =>
    call(() => window.pos.variantRestore(input)),

  inventoryList: (input: Parameters<typeof window.pos.inventoryList>[0]) =>
    call(() => window.pos.inventoryList(input)),
  inventoryMovements: (input: Parameters<typeof window.pos.inventoryMovements>[0]) =>
    call(() => window.pos.inventoryMovements(input)),
  inventoryAdjust: (input: Parameters<typeof window.pos.inventoryAdjust>[0]) =>
    call(() => window.pos.inventoryAdjust(input)),
  inventoryReconcile: () => call(() => window.pos.inventoryReconcile()),

  salesContext: () => call(() => window.pos.salesContext()),
  salesFinalize: (input: Parameters<typeof window.pos.salesFinalize>[0]) =>
    call(() => window.pos.salesFinalize(input)),
  salesGet: (input: Parameters<typeof window.pos.salesGet>[0]) =>
    call(() => window.pos.salesGet(input)),
  salesList: (input: Parameters<typeof window.pos.salesList>[0]) =>
    call(() => window.pos.salesList(input)),
  salesCashiers: () => call(() => window.pos.salesCashiers()),
  salesVoid: (input: Parameters<typeof window.pos.salesVoid>[0]) =>
    call(() => window.pos.salesVoid(input)),
  salesExportCsv: (input: Parameters<typeof window.pos.salesExportCsv>[0]) =>
    call(() => window.pos.salesExportCsv(input)),
  salesDashboard: () => call(() => window.pos.salesDashboard()),

  reportsSummary: (input: Parameters<typeof window.pos.reportsSummary>[0]) =>
    call(() => window.pos.reportsSummary(input)),
  reportsPayments: (input: Parameters<typeof window.pos.reportsPayments>[0]) =>
    call(() => window.pos.reportsPayments(input)),
  reportsTopProducts: (input: Parameters<typeof window.pos.reportsTopProducts>[0]) =>
    call(() => window.pos.reportsTopProducts(input)),
  reportsCategories: (input: Parameters<typeof window.pos.reportsCategories>[0]) =>
    call(() => window.pos.reportsCategories(input)),
  reportsTimeseries: (input: Parameters<typeof window.pos.reportsTimeseries>[0]) =>
    call(() => window.pos.reportsTimeseries(input)),
  reportsCashiers: (input: Parameters<typeof window.pos.reportsCashiers>[0]) =>
    call(() => window.pos.reportsCashiers(input)),
  reportsInventory: () => call(() => window.pos.reportsInventory()),
  reportsExport: (input: Parameters<typeof window.pos.reportsExport>[0]) =>
    call(() => window.pos.reportsExport(input)),

  receiptExport: (input: Parameters<typeof window.pos.receiptExport>[0]) =>
    call(() => window.pos.receiptExport(input)),
  receiptShowInFolder: (input: Parameters<typeof window.pos.receiptShowInFolder>[0]) =>
    call(() => window.pos.receiptShowInFolder(input)),

  usersList: (input: Parameters<typeof window.pos.usersList>[0]) =>
    call(() => window.pos.usersList(input)),
  usersCreate: (input: Parameters<typeof window.pos.usersCreate>[0]) =>
    call(() => window.pos.usersCreate(input)),
  usersUpdate: (input: Parameters<typeof window.pos.usersUpdate>[0]) =>
    call(() => window.pos.usersUpdate(input)),
  usersResetPassword: (input: Parameters<typeof window.pos.usersResetPassword>[0]) =>
    call(() => window.pos.usersResetPassword(input)),
  usersSetActive: (input: Parameters<typeof window.pos.usersSetActive>[0]) =>
    call(() => window.pos.usersSetActive(input)),

  settingsGet: () => call(() => window.pos.settingsGet()),
  settingsUpdate: (input: Parameters<typeof window.pos.settingsUpdate>[0]) =>
    call(() => window.pos.settingsUpdate(input)),
  settingsPickLogo: () => call(() => window.pos.settingsPickLogo()),
  settingsBackupCreate: () => call(() => window.pos.settingsBackupCreate()),
  settingsRestore: () => call(() => window.pos.settingsRestore()),
  settingsDiagnostics: () => call(() => window.pos.settingsDiagnostics()),
  settingsReconcileInventory: () => call(() => window.pos.settingsReconcileInventory()),
}
