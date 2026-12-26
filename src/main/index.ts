import { app, BrowserWindow, dialog, Menu, protocol, session, shell } from 'electron'
import type { MenuItemConstructorOptions, Session } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { openDatabase } from './db/connection'
import { getSchemaVersion, LATEST_SCHEMA_VERSION, migrate } from './db/migrate'
import type { DatabasePort } from './db/port'
import { registerIpc } from './ipc'
import type { IpcContext } from './ipc/context'
import { createLogger, logPathFor } from './logger'
import type { Logger } from './logger'
import { SettingsService } from './services/settings.service'
import { AuditService } from './services/audit.service'
import { SessionService } from './services/session.service'
import { AuthService } from './services/auth.service'
import { CategoryService } from './services/category.service'
import { ProductGroupService } from './services/group.service'
import { ProductService } from './services/product.service'
import { InventoryService } from './services/inventory.service'
import { SaleService } from './services/sale.service'
import { SalesCsvExportService } from './services/sales-export.service'
import { ReportService } from './services/report.service'
import { ReportExportService } from './services/report-export.service'
import { ReceiptExportService } from './services/receipt.service'
import { ChromiumReceiptRenderer } from './services/receipt.renderer'
import { ImageService } from './services/image.service'
import { ChromiumImageTranscoder } from './services/image.transcoder'
import { UserService } from './services/user.service'
import { BackupService } from './services/backup.service'
import { UpdateService } from './services/update.service'
import { createElectronUpdaterBackend } from './updater/electron.backend'
import { IMAGE_SCHEME } from '../shared/branding'
import { APP_NAME, DB_FILE_NAME } from '../shared/constants'
import type { SessionEvent, UpdateStatus } from '../shared/types'

const isDev = !app.isPackaged
const rendererDevUrl = process.env.ELECTRON_RENDERER_URL
const rendererIndex = join(__dirname, '../renderer/index.html')

/**
 * Privileged scheme used to show imported product and store branding images
 * without exposing the filesystem to the renderer (ADR-010, architecture §11).
 * Must be registered before `app.whenReady`.
 */
protocol.registerSchemesAsPrivileged([
  {
    scheme: IMAGE_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
])

let mainWindow: BrowserWindow | null = null
let database: DatabasePort | null = null
let sessions: SessionService | null = null
let transcoder: ChromiumImageTranscoder | null = null
let updatesService: UpdateService | null = null
let logger: Logger = createLogger(null, { console: isDev })

app.setName(APP_NAME)

/** Test-only: isolate userData (images, logs) during end-to-end runs. */
const userDataOverride = process.env.POS_USER_DATA
if (userDataOverride && userDataOverride.trim() !== '') {
  app.setPath('userData', userDataOverride)
}

/** Test-only: bypass the native save dialog and write receipts to this folder. */
const receiptDirOverride = process.env.POS_E2E_RECEIPT_DIR

function resolveDbPath(): string {
  const override = process.env.POS_DB_PATH
  if (override && override.trim() !== '') return override
  return join(app.getPath('userData'), DB_FILE_NAME)
}

/** Copy the database before applying pending migrations (database-design §8). */
function backupBeforeMigration(dbPath: string, userData: string): void {
  if (!existsSync(dbPath)) return
  try {
    const targetDir = join(userData, 'backups', 'migrations')
    mkdirSync(targetDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    copyFileSync(dbPath, join(targetDir, `pos-${stamp}.sqlite`))
  } catch (error) {
    logger.warn('migration.backup_failed', {
      message: error instanceof Error ? error.message : String(error),
    })
  }
}

function assertIntegrity(db: DatabasePort): void {
  const row = db.prepare('PRAGMA integrity_check').get<{ integrity_check: string }>()
  if (row?.integrity_check !== 'ok') {
    throw new Error(`Database integrity check failed: ${row?.integrity_check ?? 'no result'}`)
  }
}

function openAndMigrate(dbPath: string): { db: DatabasePort; settings: SettingsService } {
  const existedBefore = existsSync(dbPath)
  mkdirSync(dirname(dbPath), { recursive: true })

  const db = openDatabase(dbPath)

  let currentVersion = 0
  try {
    currentVersion = getSchemaVersion(db)
  } catch {
    currentVersion = 0
  }

  if (existedBefore && currentVersion < LATEST_SCHEMA_VERSION) {
    backupBeforeMigration(dbPath, app.getPath('userData'))
  }

  const result = migrate(db)
  if (result.applied.length > 0) {
    logger.info('migration.applied', { from: result.from, to: result.to, versions: result.applied })
  }
  assertIntegrity(db)

  return { db, settings: new SettingsService(db) }
}

function trustedOrigins(): string[] {
  if (rendererDevUrl) return [rendererDevUrl]
  return [pathToFileURL(join(__dirname, '../renderer/')).href]
}

function buildMenu(): void {
  // Windows/Linux production is a kiosk-style window with no menu bar.
  if (process.platform !== 'darwin' && app.isPackaged) {
    Menu.setApplicationMenu(null)
    return
  }

  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        process.platform === 'darwin' ? { role: 'close' as const } : { role: 'quit' as const },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' as const, visible: isDev },
        { role: 'toggleDevTools' as const, visible: isDev },
        { type: 'separator' as const, visible: isDev },
        { role: 'resetZoom' as const },
        { role: 'zoomIn' as const },
        { role: 'zoomOut' as const },
      ],
    },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    backgroundColor: '#F6F9F8',
    title: APP_NAME,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  })

  mainWindow.once('ready-to-show', () => {
    const contents = mainWindow?.webContents
    // Recover installs that persisted a zoom level from an earlier PNG export.
    if (mainWindow && contents && !mainWindow.isDestroyed() && contents.getZoomFactor() !== 1) {
      contents.setZoomFactor(1)
    }
    mainWindow?.show()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // No popups, no external navigation, no webviews.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    logger.warn('window.open_denied', { url })
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    event.preventDefault()
    logger.warn('navigation.denied', { url })
  })
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })

  if (rendererDevUrl) {
    void mainWindow.loadURL(rendererDevUrl)
  } else {
    void mainWindow.loadFile(rendererIndex)
  }
}

function configureSession(target: Session): void {
  target.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false)
  })
  target.setPermissionCheckHandler(() => false)

  // The shipped app is offline by design (ADR-012): no HTTP(S)/WebSocket request
  // can leave the process. In development the Vite server is still reachable.
  if (app.isPackaged) {
    target.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_details, callback) => {
        callback({ cancel: true })
      },
    )
  }
}

/** Registers the privileged image scheme handler for a given session. */
function registerImageProtocol(target: Session, images: ImageService): void {
  target.protocol.handle(IMAGE_SCHEME, (request) => {
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return new Response('Not found', { status: 404 })
    }
    const name = decodeURIComponent(url.pathname.replace(/^\//, ''))
    const file = images.resolveForProtocol(url.hostname, name)
    if (!file) return new Response('Not found', { status: 404 })
    try {
      return new Response(readFileSync(file), {
        headers: {
          'Content-Type': 'image/webp',
          'Cache-Control': 'no-store',
        },
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

/** Push a forced session ending to the renderer (idle lock, logout elsewhere). */
function broadcastSessionEvent(event: SessionEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('session.event', event)
  logger.info('session.event', { type: event.type, reason: event.reason })
}

/** Push update state changes to the authenticated renderer (R-12). */
function broadcastUpdateStatus(status: UpdateStatus): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('updates.status', { type: 'status', status })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    logger = createLogger(logPathFor(app.getPath('userData')), { console: isDev })

    const dbPath = resolveDbPath()
    let opened: { db: DatabasePort; settings: SettingsService }
    try {
      opened = openAndMigrate(dbPath)
      logger.info('app.started', {
        version: app.getVersion(),
        dbPath,
        schemaVersion: getSchemaVersion(opened.db),
      })
    } catch (error) {
      logger.error('app.startup_failed', {
        message: error instanceof Error ? error.message : String(error),
      })
      dialog.showErrorBox(
        'POS System could not start',
        `The database could not be opened or upgraded.\n\n${
          error instanceof Error ? error.message : String(error)
        }`,
      )
      app.quit()
      return
    }

    database = opened.db
    // Hidden receipt export uses its own in-memory session: its 2× PNG zoom
    // lives only there and never writes a per-host zoom level to Preferences.
    const exportSession = session.fromPartition('receipt-export')
    configureSession(session.defaultSession)
    configureSession(exportSession)

    const audit = new AuditService(opened.db)
    sessions = new SessionService(opened.settings, (event) => broadcastSessionEvent(event))
    const auth = new AuthService(opened.db, opened.settings, audit, sessions)
    transcoder = new ChromiumImageTranscoder()
    const userData = app.getPath('userData')
    const images = new ImageService(userData, transcoder)
    const categories = new CategoryService(opened.db, audit)
    const products = new ProductService(opened.db, opened.settings, audit, images)
    const groups = new ProductGroupService(opened.db, opened.settings, audit, images, products)
    const inventory = new InventoryService(opened.db, audit)
    const sales = new SaleService(opened.db, opened.settings, audit)
    const salesExport = new SalesCsvExportService({
      sales,
      chooseSavePath: async (defaultName) => {
        if (receiptDirOverride && receiptDirOverride.trim() !== '') {
          mkdirSync(receiptDirOverride, { recursive: true })
          return join(receiptDirOverride, defaultName)
        }
        const options = {
          title: 'Export sales as CSV',
          defaultPath: join(app.getPath('documents'), defaultName),
          filters: [{ name: 'CSV file', extensions: ['csv'] }],
        }
        const result =
          mainWindow && !mainWindow.isDestroyed()
            ? await dialog.showSaveDialog(mainWindow, options)
            : await dialog.showSaveDialog(options)
        return result.canceled || !result.filePath ? null : result.filePath
      },
      showItemInFolder: (path) => shell.showItemInFolder(path),
      logger,
    })
    const reports = new ReportService(opened.db)
    const reportExport = new ReportExportService({
      reports,
      chooseSavePath: async (defaultName) => {
        if (receiptDirOverride && receiptDirOverride.trim() !== '') {
          mkdirSync(receiptDirOverride, { recursive: true })
          return join(receiptDirOverride, defaultName)
        }
        const options = {
          title: 'Export report as CSV',
          defaultPath: join(app.getPath('documents'), defaultName),
          filters: [{ name: 'CSV file', extensions: ['csv'] }],
        }
        const result =
          mainWindow && !mainWindow.isDestroyed()
            ? await dialog.showSaveDialog(mainWindow, options)
            : await dialog.showSaveDialog(options)
        return result.canceled || !result.filePath ? null : result.filePath
      },
      showItemInFolder: (path) => shell.showItemInFolder(path),
      logger,
    })
    const receipts = new ReceiptExportService({
      sales,
      renderer: new ChromiumReceiptRenderer({
        devUrl: rendererDevUrl ?? null,
        filePath: join(__dirname, '../renderer/export.html'),
        session: exportSession,
      }),
      chooseSavePath: async (defaultName, format) => {
        if (receiptDirOverride && receiptDirOverride.trim() !== '') {
          mkdirSync(receiptDirOverride, { recursive: true })
          return join(receiptDirOverride, defaultName)
        }
        const options = {
          title: `Save receipt as ${format.toUpperCase()}`,
          defaultPath: join(app.getPath('documents'), defaultName),
          filters: [
            {
              name: format === 'pdf' ? 'PDF document' : 'PNG image',
              extensions: [format],
            },
          ],
        }
        const result =
          mainWindow && !mainWindow.isDestroyed()
            ? await dialog.showSaveDialog(mainWindow, options)
            : await dialog.showSaveDialog(options)
        return result.canceled || !result.filePath ? null : result.filePath
      },
      showItemInFolder: (path) => shell.showItemInFolder(path),
      logger,
    })

    const users = new UserService(opened.db, opened.settings, audit)
    const backup = new BackupService({
      db: opened.db,
      audit,
      logger,
      dbPath,
      userDataPath: userData,
      appVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      platform: process.platform,
      logPath: logPathFor(app.getPath('userData')),
      closeDb: () => {
        try {
          database?.close()
        } finally {
          database = null
        }
      },
      relaunch: () => {
        if (process.env.POS_E2E_NO_RELAUNCH === '1') {
          logger.info('backup.restore_relaunch_suppressed')
          return
        }
        app.relaunch()
        app.exit(0)
      },
    })

    const updates = new UpdateService(createElectronUpdaterBackend(logger), logger, {
      currentVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      platform: process.platform,
    })
    updatesService = updates
    updates.onChange(broadcastUpdateStatus)

    const pickLogo = async () => {
      // Test-only hook: E2E cannot drive a native dialog, so a local fixture
      // path substitutes for the picker (same pattern as POS_E2E_IMAGE_PATH).
      const fixture = process.env.POS_E2E_LOGO_PATH
      const options = {
        title: 'Select store logo',
        properties: ['openFile'] as Array<'openFile'>,
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      }
      const result =
        fixture && fixture.trim() !== ''
          ? { canceled: false, filePaths: [fixture] }
          : mainWindow && !mainWindow.isDestroyed()
            ? await dialog.showOpenDialog(mainWindow, options)
            : await dialog.showOpenDialog(options)
      if (result.canceled || !result.filePaths[0]) return { cancelled: true as const }
      const imported = await images.importLogoFromFile(result.filePaths[0])
      return { cancelled: false as const, ...imported }
    }

    const pickBackupDestination = async (): Promise<string | null> => {
      if (receiptDirOverride && receiptDirOverride.trim() !== '') {
        mkdirSync(receiptDirOverride, { recursive: true })
        return receiptDirOverride
      }
      const options = {
        title: 'Choose backup folder location',
        properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>,
        defaultPath: app.getPath('documents'),
      }
      const result =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showOpenDialog(mainWindow, options)
          : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    }

    const pickRestoreFolder = async (): Promise<string | null> => {
      const restoreOverride = process.env.POS_E2E_RESTORE_DIR
      if (restoreOverride && restoreOverride.trim() !== '') {
        if (restoreOverride === 'LATEST_IN_RECEIPT_DIR' && receiptDirOverride && receiptDirOverride.trim() !== '') {
          const entries = (await import('node:fs')).readdirSync(receiptDirOverride, { withFileTypes: true })
            .filter((e) => e.isDirectory() && e.name.startsWith('backup-'))
            .map((e) => e.name)
            .sort()
          const last = entries[entries.length - 1]
          return last ? join(receiptDirOverride, last) : null
        }
        return restoreOverride
      }
      const options = {
        title: 'Select backup folder to restore',
        properties: ['openDirectory'] as Array<'openDirectory'>,
        defaultPath: join(app.getPath('userData'), 'backups'),
      }
      const result =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showOpenDialog(mainWindow, options)
          : await dialog.showOpenDialog(options)
      return result.canceled || !result.filePaths[0] ? null : result.filePaths[0]
    }

    registerImageProtocol(session.defaultSession, images)
    registerImageProtocol(exportSession, images)

    const context: IpcContext = {
      db: opened.db,
      settings: opened.settings,
      sessions,
      auth,
      audit,
      categories,
      products,
      groups,
      images,
      inventory,
      sales,
      salesExport,
      reports,
      reportExport,
      receipts,
      users,
      backup,
      updates,
      logger,
      trustedOrigins: trustedOrigins(),
      appVersion: app.getVersion(),
      dbPath,
      isPackaged: app.isPackaged,
      platform: process.platform,
      userDataPath: userData,
      logPath: logPathFor(app.getPath('userData')),
      pickLogo,
      pickBackupDestination,
      pickRestoreFolder,
    }
    registerIpc(context)
    buildMenu()
    createWindow()
    sessions.startIdleTimer()

    // ADR-014: exactly one automatic check, packaged builds only. Never block startup on it.
    if (app.isPackaged) void updates.check().catch(() => {})

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-attach-webview', (event) => event.preventDefault())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  sessions?.stopIdleTimer()
  updatesService?.dispose()
  updatesService = null
  transcoder?.dispose()
  transcoder = null
  try {
    database?.close()
  } catch {
    // Closing is best-effort during shutdown.
  }
  database = null
})
