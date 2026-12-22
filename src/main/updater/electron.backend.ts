import { shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { ProgressInfo, UpdateDownloadedEvent, UpdateInfo } from 'electron-updater'
import { GITHUB_RELEASE_URL } from '../../shared/constants'
import type { Logger } from '../logger'
import type { UpdaterBackend, UpdaterBackendEvent } from './backend'

/**
 * The only network-capable module in the shipped app (ADR-014). It adapts
 * electron-updater's emitter to the small port used by UpdateService.
 */
export function createElectronUpdaterBackend(logger: Logger): UpdaterBackend {
  const handlers = new Set<(event: UpdaterBackendEvent) => void>()

  const emit = (event: UpdaterBackendEvent): void => {
    for (const handler of handlers) handler(event)
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowPrerelease = false
  autoUpdater.logger = {
    info: (message: unknown) => logger.info('updater.info', { message: String(message) }),
    warn: (message: unknown) => logger.warn('updater.warn', { message: String(message) }),
    error: (message: unknown) => logger.error('updater.error', { message: String(message) }),
    debug: (message: string) => logger.info('updater.debug', { message }),
  }

  const onChecking = (): void => emit({ type: 'checking' })

  const onAvailable = (info: UpdateInfo): void => {
    emit({
      type: 'available',
      version: info.version,
      ...(typeof info.releaseNotes === 'string' ? { releaseNotes: info.releaseNotes } : {}),
    })
  }

  const onNotAvailable = (info: UpdateInfo): void => {
    emit({ type: 'not-available', version: info.version })
  }

  const onProgress = (progress: ProgressInfo): void => {
    emit({
      type: 'download-progress',
      percent: progress.percent,
      transferred: progress.transferred,
      total: progress.total,
    })
  }

  const onDownloaded = (event: UpdateDownloadedEvent): void => {
    emit({ type: 'downloaded', version: event.version })
  }

  const onError = (error: Error): void => {
    logger.error('updater.failed', { message: error.message })
    emit({ type: 'error', message: error.message })
  }

  autoUpdater.on('checking-for-update', onChecking)
  autoUpdater.on('update-available', onAvailable)
  autoUpdater.on('update-not-available', onNotAvailable)
  autoUpdater.on('download-progress', onProgress)
  autoUpdater.on('update-downloaded', onDownloaded)
  autoUpdater.on('error', onError)

  return {
    onEvent(handler) {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    async checkForUpdates() {
      await autoUpdater.checkForUpdates()
    },
    async downloadUpdate() {
      await autoUpdater.downloadUpdate()
    },
    quitAndInstall() {
      autoUpdater.quitAndInstall(false, true)
    },
    async openRelease() {
      await shell.openExternal(GITHUB_RELEASE_URL)
    },
  }
}
