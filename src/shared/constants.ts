/**
 * Shared constants. Single source of truth for roles, payment methods and settings keys.
 * Mirrors docs/specs: constitution §4, architecture §10, database-design §5.
 */

export const APP_NAME = 'POS System'
export const DB_FILE_NAME = 'pos.sqlite'

/** Public update feed approved in ADR-014. Never user-configurable. */
export const GITHUB_OWNER = 'joon-ov'
export const GITHUB_REPO = 'LocalPOS'
export const GITHUB_RELEASE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`

export const ROLES = ['ADMIN', 'MANAGER', 'CASHIER'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Administrator',
  MANAGER: 'Manager',
  CASHIER: 'Cashier',
}

export const PAYMENT_METHODS = ['CASH', 'GCASH', 'MAYA', 'CARD'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  GCASH: 'GCash',
  MAYA: 'Maya',
  CARD: 'Credit/Debit Card',
}

export const DISCOUNT_TYPES = ['NONE', 'PERCENT', 'FIXED'] as const
export type DiscountType = (typeof DISCOUNT_TYPES)[number]

export const SALE_STATUSES = ['COMPLETED', 'VOIDED'] as const
export type SaleStatus = (typeof SALE_STATUSES)[number]

export const INVENTORY_MOVEMENT_TYPES = [
  'INITIAL',
  'SALE',
  'VOID_RETURN',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'CORRECTION',
] as const
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number]

/** Manual adjustment types only; system movements are never created from the UI. */
export const ADJUSTMENT_TYPES = ['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'CORRECTION'] as const
export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number]

export const SETTING_KEYS = {
  storeName: 'store.name',
  storeAddress: 'store.address',
  storeContact: 'store.contact',
  storeTin: 'store.tin',
  storeLogoPath: 'store.logoPath',
  storeReceiptFooter: 'store.receiptFooter',
  taxEnabled: 'tax.enabled',
  taxRateBp: 'tax.rateBp',
  taxInclusive: 'tax.inclusive',
  maxCashierDiscountPercent: 'pos.maxCashierDiscountPercent',
  lowStockThresholdDefault: 'pos.lowStockThresholdDefault',
  lockoutAttempts: 'security.lockoutAttempts',
  lockoutSeconds: 'security.lockoutSeconds',
  minPasswordLength: 'security.minPasswordLength',
  idleLockMinutes: 'security.idleLockMinutes',
  schemaVersion: 'app.schemaVersion',
  demoDataLoaded: 'app.demoDataLoaded',
} as const

export const DEFAULT_SETTINGS = {
  'store.name': 'My Store',
  'store.address': '',
  'store.contact': '',
  'store.tin': '',
  'store.logoPath': '',
  'store.receiptFooter': 'Thank you for your purchase!',
  'tax.enabled': 'true',
  'tax.rateBp': '1200',
  'tax.inclusive': 'false',
  'pos.maxCashierDiscountPercent': '10',
  'pos.lowStockThresholdDefault': '5',
  'security.lockoutAttempts': '5',
  'security.lockoutSeconds': '60',
  'security.minPasswordLength': '8',
  'security.idleLockMinutes': '15',
  'app.schemaVersion': '0',
  'app.demoDataLoaded': 'false',
} as const

/** Local calendar day key used for receipt numbering and reporting, e.g. 20261209. */
export function localDayKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}
