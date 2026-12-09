import { DEFAULT_SETTINGS, SETTING_KEYS } from '../../shared/constants'
import type { DatabasePort } from '../db/port'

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

  private reload(): void {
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
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, value, new Date().toISOString())
    this.cache.set(key, value)
  }

  getAll(): Record<string, string> {
    return { ...DEFAULTS, ...Object.fromEntries(this.cache) }
  }

  storeProfile(): StoreProfile {
    return {
      name: this.get(SETTING_KEYS.storeName),
      address: this.get(SETTING_KEYS.storeAddress),
      contact: this.get(SETTING_KEYS.storeContact),
      tin: this.get(SETTING_KEYS.storeTin),
      logoPath: this.get(SETTING_KEYS.storeLogoPath),
      receiptFooter: this.get(SETTING_KEYS.storeReceiptFooter),
    }
  }

  invalidate(): void {
    this.reload()
  }
}
