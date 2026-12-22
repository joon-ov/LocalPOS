import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openDatabase } from '../../src/main/db/connection'
import { migrate } from '../../src/main/db/migrate'
import type { DatabasePort } from '../../src/main/db/port'
import { SettingsService } from '../../src/main/services/settings.service'
import { AuditService } from '../../src/main/services/audit.service'
import { UserService } from '../../src/main/services/user.service'
import { BackupService } from '../../src/main/services/backup.service'
import { AppError } from '../../src/shared/errors'

const ACTOR = { id: 'admin-1', username: 'admin' }

function seedAdmin(db: DatabasePort) {
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO users (id, username, username_norm, full_name, role, password_hash, must_change_password, is_active, failed_attempts, locked_until, last_login_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'ADMIN', 'hash', 0, 1, 0, NULL, NULL, ?, ?)`,
  ).run('admin-1', 'admin', 'admin', 'Admin User', now, now)
}

describe('M8 user management', () => {
  let db: DatabasePort
  let settings: SettingsService
  let audit: AuditService
  let users: UserService

  beforeEach(() => {
    db = openDatabase(':memory:')
    migrate(db)
    settings = new SettingsService(db)
    audit = new AuditService(db)
    users = new UserService(db, settings, audit)
    seedAdmin(db)
  })

  afterEach(() => { db.close() })

  it('creates a user with temp password and unique case-insensitive username', () => {
    const created = users.create({
      fullName: 'Ana Cruz',
      username: 'ana.cruz',
      role: 'CASHIER',
      password: 'TempPass123!',
      confirmPassword: 'TempPass123!',
    }, ACTOR)
    expect(created.user.username).toBe('ana.cruz')
    expect(created.user.mustChangePassword).toBe(true)
    expect(created.user.isActive).toBe(true)

    expect(() => users.create({
      fullName: 'Ana 2',
      username: 'ANA.CRUZ',
      role: 'CASHIER',
      password: 'TempPass123!',
      confirmPassword: 'TempPass123!',
    }, ACTOR)).toThrowError(AppError)
  })

  it('blocks self-deactivation and last active admin demotion/deactivation', () => {
    expect(() => users.setActive({ userId: 'admin-1', isActive: false }, ACTOR)).toThrowError(/own administrator access/)

    // create second admin, deactivate it ok, then cannot demote/deactivate remaining
    const a2 = users.create({ fullName: 'Admin Two', username: 'admin2', role: 'ADMIN', password: 'TempPass123!', confirmPassword: 'TempPass123!' }, ACTOR)
    users.update({ userId: a2.user.id, fullName: 'Admin Two', role: 'MANAGER' }, ACTOR) // demotion ok when another admin exists
    // now only admin-1 is active admin
    expect(() => users.update({ userId: 'admin-1', fullName: 'Admin User', role: 'MANAGER' }, ACTOR)).toThrowError()
  })

  it('resets password and forces change on next login', () => {
    const u = users.create({ fullName: 'Cashier One', username: 'cash1', role: 'CASHIER', password: 'TempPass123!', confirmPassword: 'TempPass123!' }, ACTOR)
    // simulate completed first login
    db.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(u.user.id)
    const res = users.resetPassword({ userId: u.user.id, password: 'NewTemp123!', confirmPassword: 'NewTemp123!' }, ACTOR)
    expect(res.mustChangePassword).toBe(true)
    const row = db.prepare('SELECT must_change_password, failed_attempts, locked_until FROM users WHERE id = ?').get<{must_change_password:number;failed_attempts:number;locked_until:string|null}>(u.user.id)!
    expect(Number(row.must_change_password)).toBe(1)
    expect(Number(row.failed_attempts)).toBe(0)
    expect(row.locked_until).toBeNull()
  })
})

describe('M8 settings and backup', () => {
  let db: DatabasePort
  let settings: SettingsService
  let dir: string

  beforeEach(() => {
    db = openDatabase(':memory:')
    migrate(db)
    settings = new SettingsService(db)
    dir = mkdtempSync(join(tmpdir(), 'pos-m8-'))
    seedAdmin(db)
  })
  afterEach(() => { db.close() })

  it('updates typed settings and preserves unrelated keys', () => {
    const before = settings.getTyped()
    const updated = settings.updateTyped({
      store: { ...before.store, name: 'Nena Store', address: 'Manila', contact: '', tin: '', logoPath: null, receiptFooter: 'Thanks' },
      tax: { enabled: true, ratePercent: '12.5', inclusive: true },
      pos: { maxCashierDiscountPercent: 0, lowStockThresholdDefault: 7 },
      security: { lockoutAttempts: 4, lockoutSeconds: 60, minPasswordLength: 10, idleLockMinutes: 15 },
    })
    expect(updated.store.name).toBe('Nena Store')
    expect(updated.tax.rateBp).toBe(1250)
    expect(updated.tax.inclusive).toBe(true)
    expect(updated.pos.maxCashierDiscountPercent).toBe(0)
    expect(updated.security.minPasswordLength).toBe(10)
  })

  it('rejects out-of-range tax rate in service', () => {
    const before = settings.getTyped()
    expect(() => settings.updateTyped({
      store: { ...before.store, name: 'My Store' },
      tax: { enabled: true, ratePercent: '99', inclusive: false },
      pos: before.pos,
      security: before.security,
    })).toThrow(/rate/i)
  })

  it('creates backup manifest and validates/restores round trip', () => {
    // use a real file DB for backup/restore
    db.close()
    const dbPath = join(dir, 'pos.sqlite')
    const realDb = openDatabase(dbPath)
    migrate(realDb)
    const realAudit = new AuditService(realDb)
    // seed minimal
    realDb.prepare(`INSERT INTO users (id, username, username_norm, full_name, role, password_hash, must_change_password, is_active, failed_attempts, created_at, updated_at) VALUES ('admin-1','admin','admin','Admin','ADMIN','hash',0,1,0,datetime('now'),datetime('now'))`).run()
    const imagesDir = join(dir, 'images')
    mkdirSync(imagesDir, { recursive: true })
    writeFileSync(join(imagesDir, 'note.txt'), 'hi')

    let closed = false
    const backup = new BackupService({
      db: realDb,
      audit: realAudit,
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined } as never,
      dbPath,
      userDataPath: dir,
      appVersion: '0.0.0-test',
      isPackaged: false,
      platform: 'darwin',
      logPath: join(dir, 'app.log'),
      now: () => new Date('2026-12-17T00:00:00.000Z'),
      closeDb: () => { if (!closed) { realDb.close(); closed = true } },
      relaunch: () => {},
    })

    const created = backup.createBackup(ACTOR, join(dir, 'backups'))
    expect(existsSync(join(created.folderPath, 'pos.sqlite'))).toBe(true)
    expect(existsSync(join(created.folderPath, 'manifest.json'))).toBe(true)
    expect(created.manifest.dbSha256).toHaveLength(64)

    // validate ok
    const manifest = backup.validateBackupFolder(created.folderPath)
    expect(manifest.schemaVersion).toBeGreaterThan(0)

    // corrupt checksum
    const badDir = join(dir, 'bad')
    mkdirSync(badDir, { recursive: true })
    writeFileSync(join(badDir, 'manifest.json'), JSON.stringify({ ...manifest, dbSha256: '0'.repeat(64) }))
    writeFileSync(join(badDir, 'pos.sqlite'), readFileSync(join(created.folderPath, 'pos.sqlite')))
    expect(() => backup.validateBackupFolder(badDir)).toThrow(/checksum/i)

    // restore works (uses the still-open db handle until closeDb called)
    // Need a fresh db for restore because createBackup used realDb
    if (!closed) { realDb.close(); closed = true }
    const realDb2 = openDatabase(dbPath)
    const backup2 = new BackupService({
      db: realDb2,
      audit: new AuditService(realDb2),
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined } as never,
      dbPath,
      userDataPath: dir,
      appVersion: '0.0.0-test',
      isPackaged: false,
      platform: 'darwin',
      logPath: join(dir, 'app.log'),
      closeDb: () => { try { realDb2.close() } catch { /* already closed */ } },
      relaunch: () => {},
    })
    const restored = backup2.restoreBackup(created.folderPath, ACTOR)
    expect(restored.restartRequired).toBe(true)
    expect(existsSync(restored.preRestoreCopyPath)).toBe(true)
  })
})
