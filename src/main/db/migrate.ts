import initSql from '../../../database/migrations/001_init.sql?raw'
import seedDefaultsSql from '../../../database/migrations/002_seed_defaults.sql?raw'
import variantGroupsSql from '../../../database/migrations/003_product_variant_groups.sql?raw'
import { withTransaction } from './transaction'
import type { DatabasePort } from './port'
import { SETTING_KEYS } from '../../shared/constants'

/**
 * Forward-only migration list (database-design.md §8).
 * Adding a migration means adding a new file AND an entry here. Applied
 * migrations are never edited.
 */
export interface Migration {
  version: number
  name: string
  sql: string
}

export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: '001_init', sql: initSql },
  { version: 2, name: '002_seed_defaults', sql: seedDefaultsSql },
  { version: 3, name: '003_product_variant_groups', sql: variantGroupsSql },
]

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0

export interface MigrationResult {
  from: number
  to: number
  applied: number[]
}

const SCHEMA_MIGRATIONS_DDL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version     INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    applied_at  TEXT NOT NULL
  )
`

export function getSchemaVersion(db: DatabasePort): number {
  const row = db
    .prepare('SELECT MAX(version) AS version FROM schema_migrations')
    .get<{ version: number | null }>()
  return Number(row?.version ?? 0)
}

export function migrate(db: DatabasePort): MigrationResult {
  db.exec(SCHEMA_MIGRATIONS_DDL)

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version')
    .all<{ version: number }>()
  const applied = appliedRows.map((row) => Number(row.version))
  const from = applied.length > 0 ? Math.max(...applied) : 0

  let current = from
  const newlyApplied: number[] = []

  for (const migration of MIGRATIONS) {
    if (applied.includes(migration.version)) continue

    if (migration.version !== current + 1) {
      throw new Error(
        `Migration ${migration.version} (${migration.name}) is out of order; expected ${current + 1}`,
      )
    }

    withTransaction(db, () => {
      db.exec(migration.sql)
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        new Date().toISOString(),
      )
    })

    current = migration.version
    newlyApplied.push(migration.version)
  }

  // Keep the typed setting in step with the highest applied migration.
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(SETTING_KEYS.schemaVersion, String(current), new Date().toISOString())

  return { from, to: current, applied: newlyApplied }
}
