import { GITHUB_RELEASE_URL } from '../../shared/constants'
import { AppError } from '../../shared/errors'
import type { UpdateStatus } from '../../shared/types'
import type { Logger } from '../logger'
import type { UpdaterBackend, UpdaterBackendEvent } from '../updater/backend'

/** Admin-only update state machine. Platform/package gating lives here, not in the renderer. */
export class UpdateService {
  private status: UpdateStatus
  private readonly subscribers = new Set<(status: UpdateStatus) => void>()
  private readonly unsubscribeBackend: () => void
  private checkPromise: Promise<UpdateStatus> | null = null
  private downloadPromise: Promise<UpdateStatus> | null = null

  constructor(
    private readonly backend: UpdaterBackend,
    private readonly logger: Logger,
    private readonly options: {
      currentVersion: string
      isPackaged: boolean
      platform: string
    },
  ) {
    this.status = {
      state: options.isPackaged ? 'checking' : 'unavailable',
      currentVersion: options.currentVersion,
      availableVersion: null,
      progress: null,
      message: null,
      releaseUrl: GITHUB_RELEASE_URL,
      canDownload: false,
      canInstall: false,
      checkedAt: null,
    }
    this.unsubscribeBackend = backend.onEvent((event) => this.onBackendEvent(event))
  }

  get(): UpdateStatus {
    return this.status
  }

  onChange(handler: (status: UpdateStatus) => void): () => void {
    this.subscribers.add(handler)
    handler(this.status)
    return () => this.subscribers.delete(handler)
  }

  dispose(): void {
    this.unsubscribeBackend()
    this.subscribers.clear()
  }

  async check(): Promise<UpdateStatus> {
    this.assertPackaged()
    if (this.checkPromise) return this.checkPromise
    if (this.status.state === 'downloaded') return this.status

    this.set({ state: 'checking', message: null })
    this.checkPromise = this.backend
      .checkForUpdates()
      .then(() => this.get())
      .catch((error: unknown) => {
        this.fail(error)
        throw new AppError('UPDATE_FAILED', 'Could not check for updates. Try again later.')
      })
      .finally(() => {
        this.checkPromise = null
      })
    return this.checkPromise
  }

  async download(): Promise<UpdateStatus> {
    this.assertPackaged()
    if (this.options.platform !== 'win32') {
      throw new AppError('UPDATE_UNAVAILABLE', 'Open the release page to update on macOS.')
    }
    if (this.checkPromise) {
      throw new AppError('CONFLICT', 'A check is already in progress.')
    }
    if (this.status.state !== 'available') {
      throw new AppError('CONFLICT', 'No update is ready for that action.')
    }
    if (this.downloadPromise) return this.downloadPromise

    this.set({ state: 'downloading', progress: null, message: null })
    this.downloadPromise = this.backend
      .downloadUpdate()
      .then(() => {
        if (this.status.state === 'downloading') {
          this.set({
            state: 'downloaded',
            progress: { percent: 100, transferred: 1, total: 1 },
          })
        }
        return this.get()
      })
      .catch((error: unknown) => {
        this.fail(error)
        throw new AppError('UPDATE_FAILED', 'Could not check for updates. Try again later.')
      })
      .finally(() => {
        this.downloadPromise = null
      })
    return this.downloadPromise
  }

  install(): void {
    this.assertPackaged()
    if (this.options.platform !== 'win32') {
      throw new AppError('UPDATE_UNAVAILABLE', 'Open the release page to update on macOS.')
    }
    if (this.checkPromise || this.downloadPromise) {
      throw new AppError('CONFLICT', 'An update operation is already in progress.')
    }
    if (this.status.state !== 'downloaded') {
      throw new AppError('CONFLICT', 'No update is ready for that action.')
    }
    this.logger.info('updater.install_requested', { version: this.status.availableVersion })
    this.backend.quitAndInstall()
  }

  async openRelease(): Promise<void> {
    try {
      await this.backend.openRelease()
      this.logger.info('updater.release_page_opened')
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      this.logger.error('updater.release_open_failed', { message })
      throw new AppError('UPDATE_FAILED', 'Could not open the release page.')
    }
  }

  private assertPackaged(): void {
    if (!this.options.isPackaged) {
      throw new AppError('UPDATE_UNAVAILABLE', 'Updates work only in the installed app.')
    }
  }

  private onBackendEvent(event: UpdaterBackendEvent): void {
    switch (event.type) {
      case 'checking':
        this.set({ state: 'checking', progress: null, message: null })
        break
      case 'available': {
        const manual = this.options.platform !== 'win32'
        this.set({
          state: manual ? 'manual' : 'available',
          availableVersion: event.version,
          progress: null,
          checkedAt: new Date().toISOString(),
          message: manual ? 'Open the release page to install this update.' : null,
        })
        break
      }
      case 'not-available':
        this.set({
          state: 'up-to-date',
          availableVersion: null,
          progress: null,
          checkedAt: new Date().toISOString(),
          message: null,
        })
        break
      case 'download-progress':
        this.set({
          state: 'downloading',
          progress: {
            percent: event.percent,
            transferred: event.transferred,
            total: event.total,
          },
          message: null,
        })
        break
      case 'downloaded':
        this.set({
          state: 'downloaded',
          availableVersion: event.version,
          progress: { percent: 100, transferred: 1, total: 1 },
          checkedAt: new Date().toISOString(),
          message: null,
        })
        break
      case 'error':
        this.fail(errorFromMessage(event.message))
        break
    }
  }

  private fail(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error)
    this.logger.error('updater.failed', { message })
    this.set({
      state: 'error',
      message: 'Could not check for updates. Try again later.',
      progress: null,
    })
  }

  private set(patch: Partial<UpdateStatus>): void {
    const merged = this.build({ ...this.status, ...patch })
    if (merged === this.status) return
    this.status = merged
    this.logger.info('updater.state', {
      state: merged.state,
      currentVersion: merged.currentVersion,
      availableVersion: merged.availableVersion,
    })
    for (const subscriber of this.subscribers) subscriber(merged)
  }

  private build(overrides: Partial<UpdateStatus>): UpdateStatus {
    const state = overrides.state ?? this.status.state
    const isWindows = this.options.platform === 'win32'
    return {
      state,
      currentVersion: overrides.currentVersion ?? this.options.currentVersion,
      availableVersion: overrides.availableVersion ?? this.status.availableVersion ?? null,
      progress: overrides.progress ?? this.status.progress ?? null,
      message: overrides.message ?? this.status.message ?? null,
      releaseUrl: GITHUB_RELEASE_URL,
      canDownload: state === 'available' && isWindows && this.options.isPackaged,
      canInstall: state === 'downloaded' && isWindows && this.options.isPackaged,
      checkedAt: overrides.checkedAt ?? this.status.checkedAt ?? null,
    }
  }
}

function errorFromMessage(message: string): Error {
  return new Error(message)
}
