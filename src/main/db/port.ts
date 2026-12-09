/**
 * Driver-agnostic database port (ADR-013).
 * Services depend on this interface, never on `node:sqlite` directly, so the
 * driver could be replaced without touching business code.
 */

export type SqlValue = null | number | bigint | string | Uint8Array

/** A returned row. Values are what SQLite hands back (no coercion). */
export type DbRow = Record<string, SqlValue>

export interface StatementResult {
  changes: number | bigint
  lastInsertRowid: number | bigint
}

export interface StatementPort {
  run(...params: SqlValue[]): StatementResult
  get<RowT = DbRow>(...params: SqlValue[]): RowT | undefined
  all<RowT = DbRow>(...params: SqlValue[]): RowT[]
}

export interface DatabasePort {
  readonly path: string
  readonly isOpen: boolean
  exec(sql: string): void
  prepare(sql: string): StatementPort
  close(): void
}
