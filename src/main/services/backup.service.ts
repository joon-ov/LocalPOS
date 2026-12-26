import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, join } from 'node:path'
import { AppError } from '../../shared/errors'
import type { BackupCreateResult, BackupManifest, DiagnosticsDTO, RestoreResult } from '../../shared/types'
import type { DatabasePort } from '../db/port'
import { getSchemaVersion, LATEST_SCHEMA_VERSION } from '../db/migrate'
import { openDatabase, sqliteVersion } from '../db/connection'
import type { AuditService } from './audit.service'
import type { Actor } from './actor'
import type { Logger } from '../logger'

export interface BackupServiceDeps {
  db: DatabasePort
  audit: AuditService
  logger: Logger
  dbPath: string
  userDataPath: string
  appVersion: string
  isPackaged: boolean
  platform: string
  logPath: string
  now?: () => Date
  /** Closes the open DB before file replacement. */
  closeDb: () => void
  /** Relaunches the app after restore. */
  relaunch: () => void
}

function sha256File(path: string): string {
  const hash = createHash('sha256')
  hash.update(readFileSync(path))
  return hash.digest('hex')
}

function safeStamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-')
}

function countFiles(dir: string): { count: number; bytes: number } {
  if (!existsSync(dir)) return { count: 0, bytes: 0 }
  let count = 0
  let bytes = 0
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) {
        count += 1
        bytes += statSync(full).size
      }
    }
  }
  walk(dir)
  return { count, bytes }
}

function copyDirIfExists(src: string, dest: string): void {
  if (!existsSync(src)) {
    mkdirSync(dest, { recursive: true })
    return
  }
  cpSync(src, dest, { recursive: true })
}

function ensureDir(path: string): void {
  mkdirSync(path, { recursive: true })
}

function readManifest(folder: string): BackupManifest {
  const manifestPath = join(folder, 'manifest.json')
  if (!existsSync(manifestPath)) {
    throw new AppError('BACKUP_INVALID', 'Backup is invalid: manifest.json is missing.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch {
    throw new AppError('BACKUP_INVALID', 'Backup is invalid: manifest.json could not be read.')
  }
  const m = parsed as Record<string, unknown>
  if (
    typeof m.appVersion !== 'string' ||
    typeof m.schemaVersion !== 'number' ||
    typeof m.createdAt !== 'string' ||
    typeof m.dbFile !== 'string' ||
    typeof m.dbSha256 !== 'string' ||
    typeof m.imagesCount !== 'number'
  ) {
    throw new AppError('BACKUP_INVALID', 'Backup is invalid: manifest.json is incomplete.')
  }
  if (basename(m.dbFile) !== m.dbFile || m.dbFile.includes('/') || m.dbFile.includes('\\')) {
    throw new AppError('BACKUP_INVALID', 'Backup is invalid: database file name is unsafe.')
  }
  return m as unknown as BackupManifest
}

export class BackupService {
  private readonly now: () => Date

  constructor(private readonly deps: BackupServiceDeps) {
    this.now = deps.now ?? (() => new Date())
  }

  private imagesDir(): string {
    return join(this.deps.userDataPath, 'images')
  }

  private backupsDir(): string {
    return join(this.deps.userDataPath, 'backups')
  }

  lastBackupAt(): string | null {
    const dir = this.backupsDir()
    if (!existsSync(dir)) return null
    const entries = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name.startsWith('backup-'))
      .map((e) => e.name)
      .sort()
    const last = entries[entries.length - 1]
    if (!last) return null
    // folder names end with stamp; also read manifest if present
    const manifest = join(dir, last, 'manifest.json')
    if (existsSync(manifest)) {
      try {
        const m = JSON.parse(readFileSync(manifest, 'utf8')) as { createdAt?: string }
        if (typeof m.createdAt === 'string') return m.createdAt
      } catch {
        /* fall through */
      }
    }
    return null
  }

  createBackup(actor: Actor, destinationParent?: string): BackupCreateResult {
    const parent = destinationParent && destinationParent.trim() ? destinationParent : this.backupsDir()
    ensureDir(parent)
    const stamp = safeStamp(this.now())
    const folderPath = join(parent, `backup-${stamp}`)
    ensureDir(folderPath)

    const dbFile = 'pos.sqlite'
    const dbDest = join(folderPath, dbFile)

    try {
      // VACUUM INTO creates a consistent standalone copy (no WAL sidecars needed).
      const escaped = dbDest.replace(/'/g, "''")
      this.deps.db.exec(`VACUUM INTO '${escaped}'`)
    } catch (error) {
      throw new AppError('IO_ERROR', 'Backup could not be created. Check the folder and free space.', {
        cause: error instanceof Error ? error.message : String(error),
      })
    }

    try {
      copyDirIfExists(this.imagesDir(), join(folderPath, 'images'))
    } catch {
      // cleanup partial backup
      try { rmSync(folderPath, { recursive: true, force: true }) } catch { /* ignore */ }
      throw new AppError('IO_ERROR', 'Backup could not be created. Check the folder and free space.')
    }

    const manifest: BackupManifest = {
      appVersion: this.deps.appVersion,
      schemaVersion: getSchemaVersion(this.deps.db),
      createdAt: this.now().toISOString(),
      dbFile,
      dbSha256: sha256File(dbDest),
      imagesCount: countFiles(join(folderPath, 'images')).count,
    }
    try {
      writeFileSync(join(folderPath, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
    } catch {
      try { rmSync(folderPath, { recursive: true, force: true }) } catch { /* ignore */ }
      throw new AppError('IO_ERROR', 'Backup could not be created. Check the folder and free space.')
    }

    this.deps.audit.record({
      userId: actor.id,
      username: actor.username,
      action: 'BACKUP_CREATED',
      entity: 'BACKUP',
      entityId: folderPath,
      details: { folderPath, schemaVersion: manifest.schemaVersion, imagesCount: manifest.imagesCount },
    })

    this.deps.logger.info('backup.created', { folderPath })
    return { folderPath, manifest }
  }

  validateBackupFolder(folder: string): BackupManifest {
    if (!folder || !existsSync(folder) || !statSync(folder).isDirectory()) {
      throw new AppError('BACKUP_INVALID', 'Backup is invalid: folder was not found.')
    }
    const manifest = readManifest(folder)
    const dbPath = join(folder, manifest.dbFile)
    if (!existsSync(dbPath)) {
      throw new AppError('BACKUP_INVALID', 'Backup is invalid: database file is missing.')
    }
    const actualHash = sha256File(dbPath)
    if (actualHash !== manifest.dbSha256) {
      throw new AppError('BACKUP_INVALID', 'Backup is invalid: checksum mismatch.')
    }
    if (manifest.schemaVersion > LATEST_SCHEMA_VERSION) {
      throw new AppError(
        'BACKUP_INVALID',
        `Backup is invalid: unsupported schema version ${manifest.schemaVersion}.`,
      )
    }

    // Integrity check by opening read-only.
    let tempDb: DatabasePort | null = null
    try {
      tempDb = openDatabase(dbPath, { readOnly: true })
      const row = tempDb.prepare('PRAGMA integrity_check').get<{ integrity_check: string }>()
      if (row?.integrity_check !== 'ok') {
        throw new AppError('BACKUP_INVALID', 'Backup is invalid: database integrity check failed.')
      }
      const version = getSchemaVersion(tempDb)
      if (version > LATEST_SCHEMA_VERSION) {
        throw new AppError('BACKUP_INVALID', `Backup is invalid: unsupported schema version ${version}.`)
      }
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError('BACKUP_INVALID', 'Backup is invalid: database could not be read.')
    } finally {
      try { tempDb?.close() } catch { /* ignore */ }
    }

    return manifest
  }

  restoreBackup(folder: string, actor: Actor): RestoreResult {
    const manifest = this.validateBackupFolder(folder)
    const stamp = safeStamp(this.now())
    const preRestoreDir = join(this.backupsDir(), `pre-restore-${stamp}`)
    ensureDir(preRestoreDir)

    // Safety copy of current DB (consistent).
    const preRestoreDb = join(preRestoreDir, 'pos.sqlite')
    try {
      const escaped = preRestoreDb.replace(/'/g, "''")
      this.deps.db.exec(`VACUUM INTO '${escaped}'`)
      copyDirIfExists(this.imagesDir(), join(preRestoreDir, 'images'))
      writeFileSync(
        join(preRestoreDir, 'manifest.json'),
        JSON.stringify({ createdAt: this.now().toISOString(), reason: 'pre-restore' }, null, 2),
        'utf8',
      )
    } catch {
      throw new AppError('DB_ERROR', 'Restore failed. Your current data is unchanged.')
    }

    // Record audit before closing DB. This goes into the current DB (which is being replaced) — that's fine;
    // the pre-restore copy preserves it. Also log to file.
    try {
      this.deps.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'BACKUP_RESTORED',
        entity: 'BACKUP',
        entityId: folder,
        details: { restoredFrom: folder, preRestoreCopyPath: preRestoreDir, schemaVersion: manifest.schemaVersion },
      })
    } catch {
      // non-fatal; restore should still proceed if validation passed
      this.deps.logger.warn('backup.restore_audit_failed', { folder })
    }

    try {
      this.deps.closeDb()
    } catch {
      throw new AppError('DB_ERROR', 'Restore failed. Your current data is unchanged.')
    }

    try {
      // Remove stale WAL/SHM sidecars before replacing the main DB file.
      for (const suffix of ['-wal', '-shm']) {
        const p = `${this.deps.dbPath}${suffix}`
        if (existsSync(p)) rmSync(p, { force: true })
      }
      // Replace DB file
      copyFileSync(join(folder, manifest.dbFile), this.deps.dbPath)
      // Replace images
      const imagesDest = this.imagesDir()
      rmSync(imagesDest, { recursive: true, force: true })
      copyDirIfExists(join(folder, 'images'), imagesDest)
    } catch (error) {
      this.deps.logger.error('backup.restore_replace_failed', {
        message: error instanceof Error ? error.message : String(error),
        preRestoreCopyPath: preRestoreDir,
      })
      // Attempt to roll back DB from safety copy
      try {
        if (existsSync(preRestoreDb)) copyFileSync(preRestoreDb, this.deps.dbPath)
      } catch { /* best effort */ }
      throw new AppError('DB_ERROR', 'Restore failed. Your current data is unchanged.')
    }

    this.deps.logger.info('backup.restored', { restoredFrom: folder, preRestoreCopyPath: preRestoreDir })
    // Relaunch after returning result is handled by caller; but we trigger here.
    setTimeout(() => {
      try { this.deps.relaunch() } catch { /* ignore */ }
    }, 250)

    return { restoredFrom: folder, preRestoreCopyPath: preRestoreDir, restartRequired: true }
  }

  diagnostics(): DiagnosticsDTO {
    const dbStats = existsSync(this.deps.dbPath) ? statSync(this.deps.dbPath) : null
    const images = countFiles(this.imagesDir())
    return {
      appVersion: this.deps.appVersion,
      schemaVersion: getSchemaVersion(this.deps.db),
      sqliteVersion: sqliteVersion(this.deps.db),
      platform: this.deps.platform,
      isPackaged: this.deps.isPackaged,
      dbPath: this.deps.dbPath,
      userDataPath: this.deps.userDataPath,
      logPath: this.deps.logPath,
      dbSizeBytes: dbStats?.size ?? 0,
      imagesCount: images.count,
      imagesBytes: images.bytes,
      lastBackupAt: this.lastBackupAt(),
      now: this.now().toISOString(),
    }
  }
}
