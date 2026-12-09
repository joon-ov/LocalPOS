import { DatabaseSync } from 'node:sqlite'
import type { DatabasePort, DbRow, SqlValue, StatementPort } from './port'

/**
 * PRAGMAs from specs/database-design.md §1.
 * `recursive_triggers` must stay OFF: the `updated_at` triggers perform an
 * inner UPDATE and would otherwise recurse.
 */
const BUSY_TIMEOUT_MS = 5000

export interface OpenDatabaseOptions {
  readOnly?: boolean
}

class SqliteStatement implements StatementPort {
  constructor(private readonly statement: ReturnType<DatabaseSync['prepare']>) {}

  run(...params: SqlValue[]) {
    const result = this.statement.run(...params)
    return { changes: result.changes, lastInsertRowid: result.lastInsertRowid }
  }

  get<RowT = DbRow>(...params: SqlValue[]): RowT | undefined {
    return this.statement.get(...params) as unknown as RowT | undefined
  }

  all<RowT = DbRow>(...params: SqlValue[]): RowT[] {
    return this.statement.all(...params) as unknown as RowT[]
  }
}

class SqliteDatabase implements DatabasePort {
  readonly path: string
  private readonly db: DatabaseSync

  constructor(path: string, options: OpenDatabaseOptions) {
    this.path = path
    this.db = new DatabaseSync(path, {
      readOnly: options.readOnly ?? false,
      enableForeignKeyConstraints: true,
      timeout: BUSY_TIMEOUT_MS,
    })

    if (!options.readOnly) {
      this.db.exec('PRAGMA journal_mode = WAL')
      this.db.exec('PRAGMA synchronous = FULL')
      this.db.exec('PRAGMA temp_store = MEMORY')
    }
    this.db.exec('PRAGMA foreign_keys = ON')
    this.db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`)

    const recursive = this.db.prepare('PRAGMA recursive_triggers').get() as
      | { recursive_triggers?: number | bigint }
      | undefined
    if (Number(recursive?.recursive_triggers ?? 0) !== 0) {
      this.db.exec('PRAGMA recursive_triggers = OFF')
    }
  }

  get isOpen(): boolean {
    return this.db.isOpen
  }

  exec(sql: string): void {
    this.db.exec(sql)
  }

  prepare(sql: string): StatementPort {
    return new SqliteStatement(this.db.prepare(sql))
  }

  close(): void {
    if (this.db.isOpen) this.db.close()
  }
}

export function openDatabase(path: string, options: OpenDatabaseOptions = {}): DatabasePort {
  return new SqliteDatabase(path, options)
}

export function sqliteVersion(db: DatabasePort): string {
  const row = db.prepare('SELECT sqlite_version() AS version').get<{ version: string }>()
  return row?.version ?? 'unknown'
}
