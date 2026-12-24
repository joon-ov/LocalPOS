import { STORE_LOGO_ERROR, isStoreLogoPath } from '../../shared/branding'
import { DEFAULT_SETTINGS, SETTING_KEYS } from '../../shared/constants'
import { AppError } from '../../shared/errors'
import type { SettingsUpdateInput } from '../../shared/schemas'
import type { SettingsDTO } from '../../shared/types'
import type { DatabasePort } from '../db/port'
import { withTransaction } from '../db/transaction'

/**
 * Typed access to the `settings` key/value table (architecture §10).
 * Values are stored as text; parsing/validation happens here. Cached after
 * the first read and invalidated on write.
 */
const DEFAULTS: Record<string, string> = { ...DEFAULT_SETTINGS }

export interface StoreProfile {
  name: string
  address: string
  contact: string
  tin: string
  logoPath: string
  receiptFooter: string
}

export class SettingsService {
  private cache = new Map<string, string>()

  constructor(private readonly db: DatabasePort) {
    this.reload()
  }

  reload(): void {
    const rows = this.db.prepare('SELECT key, value FROM settings').all<{
      key: string
      value: string
    }>()
    this.cache = new Map(rows.map((row) => [row.key, row.value]))
  }

  get(key: string): string {
    return this.cache.get(key) ?? DEFAULTS[key] ?? ''
  }

  getBoolean(key: string): boolean {
    return this.get(key).toLowerCase() === 'true'
  }

  getInt(key: string, fallback = 0): number {
    const parsed = Number.parseInt(this.get(key), 10)
    return Number.isFinite(parsed) ? parsed : fallback
  }

  set(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, value)
    this.cache.set(key, value)
  }

  /** Compatibility for older callers. */
  invalidate(): void {
    this.reload()
  }

  storeProfile(): StoreProfile {
    const s = this.getTyped().store
    return { ...s }
  }

  getTyped(): SettingsDTO {
    return {
      store: {
        name: this.get(SETTING_KEYS.storeName),
        address: this.get(SETTING_KEYS.storeAddress),
        contact: this.get(SETTING_KEYS.storeContact),
        tin: this.get(SETTING_KEYS.storeTin),
        logoPath: this.get(SETTING_KEYS.storeLogoPath),
        receiptFooter: this.get(SETTING_KEYS.storeReceiptFooter),
      },
      tax: {
        enabled: this.getBoolean(SETTING_KEYS.taxEnabled),
        rateBp: this.getInt(SETTING_KEYS.taxRateBp, 1200),
        inclusive: this.getBoolean(SETTING_KEYS.taxInclusive),
      },
      pos: {
        maxCashierDiscountPercent: this.getInt(SETTING_KEYS.maxCashierDiscountPercent, 10),
        lowStockThresholdDefault: this.getInt(SETTING_KEYS.lowStockThresholdDefault, 5),
      },
      security: {
        lockoutAttempts: this.getInt(SETTING_KEYS.lockoutAttempts, 5),
        lockoutSeconds: this.getInt(SETTING_KEYS.lockoutSeconds, 60),
        minPasswordLength: this.getInt(SETTING_KEYS.minPasswordLength, 8),
        idleLockMinutes: this.getInt(SETTING_KEYS.idleLockMinutes, 15),
      },
    }
  }

  updateTyped(input: SettingsUpdateInput): SettingsDTO {
    if (!input.store.name.trim()) {
      throw new AppError('VALIDATION_ERROR', 'Store name is required.', { 'store.name': 'Store name is required.' })
    }
    const logoPath = input.store.logoPath ?? ''
    if (logoPath && !isStoreLogoPath(logoPath)) {
      throw new AppError('VALIDATION_ERROR', STORE_LOGO_ERROR, { 'store.logoPath': STORE_LOGO_ERROR })
    }
    const rateBp = Math.round(Number(input.tax.ratePercent) * 100)
    if (!Number.isFinite(rateBp) || rateBp < 0 || rateBp > 5000) {
      throw new AppError('VALIDATION_ERROR', 'Enter a rate between 0 and 50.', {
        'tax.ratePercent': 'Enter a rate between 0 and 50.',
      })
    }

    const entries: Array<[string, string]> = [
      [SETTING_KEYS.storeName, input.store.name.trim()],
      [SETTING_KEYS.storeAddress, input.store.address.trim()],
      [SETTING_KEYS.storeContact, input.store.contact.trim()],
      [SETTING_KEYS.storeTin, input.store.tin.trim()],
      [SETTING_KEYS.storeLogoPath, input.store.logoPath ?? ''],
      [SETTING_KEYS.storeReceiptFooter, input.store.receiptFooter.trim()],
      [SETTING_KEYS.taxEnabled, String(input.tax.enabled)],
      [SETTING_KEYS.taxRateBp, String(rateBp)],
      [SETTING_KEYS.taxInclusive, String(input.tax.inclusive)],
      [SETTING_KEYS.maxCashierDiscountPercent, String(input.pos.maxCashierDiscountPercent)],
      [SETTING_KEYS.lowStockThresholdDefault, String(input.pos.lowStockThresholdDefault)],
      [SETTING_KEYS.lockoutAttempts, String(input.security.lockoutAttempts)],
      [SETTING_KEYS.lockoutSeconds, String(input.security.lockoutSeconds)],
      [SETTING_KEYS.minPasswordLength, String(input.security.minPasswordLength)],
      [SETTING_KEYS.idleLockMinutes, String(input.security.idleLockMinutes)],
    ]

    withTransaction(this.db, () => {
      const stmt = this.db.prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      for (const [key, value] of entries) stmt.run(key, value)
    })
    this.reload()
    return this.getTyped()
  }
}
