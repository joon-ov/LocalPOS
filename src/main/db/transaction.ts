import type { DatabasePort } from './port'

/**
 * All multi-statement writes go through here (architecture §7).
 * Uses BEGIN IMMEDIATE so the write lock is taken up front and a sale cannot
 * interleave with another writer.
 *
 * Nesting: an inner call joins the outer transaction. Only the outermost
 * commits or rolls back.
 */
const depths = new WeakMap<DatabasePort, number>()

export function withTransaction<T>(db: DatabasePort, fn: () => T): T {
  const depth = depths.get(db) ?? 0

  if (depth > 0) {
    depths.set(db, depth + 1)
    try {
      return fn()
    } finally {
      depths.set(db, depth)
    }
  }

  db.exec('BEGIN IMMEDIATE')
  depths.set(db, 1)
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // A failed rollback must not mask the original error.
    }
    throw error
  } finally {
    depths.delete(db)
  }
}

export function inTransaction(db: DatabasePort): boolean {
  return (depths.get(db) ?? 0) > 0
}
