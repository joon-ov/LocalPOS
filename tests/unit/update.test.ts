import { describe, expect, it, vi } from 'vitest'
import { checkAccess } from '../../src/main/ipc/policy'
import { UpdateService } from '../../src/main/services/update.service'
import { installAllowed } from '../../src/renderer/lib/update'
import type { UpdaterBackend, UpdaterBackendEvent } from '../../src/main/updater/backend'
import type { Logger } from '../../src/main/logger'
import type { Session, UpdateStatus } from '../../src/shared/types'

class FakeBackend implements UpdaterBackend {
  readonly handlers = new Set<(event: UpdaterBackendEvent) => void>()
  checks = 0
  downloads = 0
  installs = 0
  opens = 0
  checkResult: 'available' | 'none' | 'error' = 'available'
  deferred = false
  openFails = false

  private releaseCheck: (() => void) | null = null

  onEvent(handler: (event: UpdaterBackendEvent) => void): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  emit(event: UpdaterBackendEvent): void {
    for (const handler of this.handlers) handler(event)
  }

  async checkForUpdates(): Promise<void> {
    this.checks += 1
    this.emit({ type: 'checking' })
    if (this.deferred) {
      await new Promise<void>((resolve) => {
        this.releaseCheck = resolve
      })
    }
    if (this.checkResult === 'error') throw new Error('feed unavailable')
    if (this.checkResult === 'available') this.emit({ type: 'available', version: '0.2.0' })
    else this.emit({ type: 'not-available', version: '0.1.0' })
  }

  finishCheck(): void {
    this.releaseCheck?.()
    this.releaseCheck = null
  }

  async downloadUpdate(): Promise<void> {
    this.downloads += 1
    this.emit({ type: 'download-progress', percent: 50, transferred: 500, total: 1000 })
    this.emit({ type: 'downloaded', version: '0.2.0' })
  }

  quitAndInstall(): void {
    this.installs += 1
  }

  async openRelease(): Promise<void> {
    this.opens += 1
    if (this.openFails) throw new Error('browser unavailable')
  }
}

const logger: Logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }

function serviceFor(platform: string, isPackaged: boolean, backend: FakeBackend) {
  return new UpdateService(backend, logger, {
    currentVersion: '0.1.0',
    isPackaged,
    platform,
  })
}

function expectUpdateErrorCode(fn: () => void, code: string): void {
  try {
    fn()
  } catch (error) {
    expect(error).toMatchObject({ code })
    return
  }
  throw new Error(`Expected an error with code ${code}`)
}

function session(role: 'ADMIN' | 'CASHIER'): Session {
  return {
    user: { id: 'u1', username: role.toLowerCase(), fullName: 'User', role },
    permissions: [],
    mustChangePassword: false,
    loginAt: new Date().toISOString(),
  }
}

describe('UpdateService', () => {
  it('reports unavailable and performs no request in development', async () => {
    const backend = new FakeBackend()
    const service = serviceFor('win32', false, backend)

    expect(service.get().state).toBe('unavailable')
    await expect(service.check()).rejects.toMatchObject({ code: 'UPDATE_UNAVAILABLE' })
    await expect(service.download()).rejects.toMatchObject({ code: 'UPDATE_UNAVAILABLE' })
    expectUpdateErrorCode(() => service.install(), 'UPDATE_UNAVAILABLE')
    expect(backend.checks).toBe(0)
    expect(backend.downloads).toBe(0)
  })

  it('runs the full Windows check/download/install flow and pushes each state', async () => {
    const backend = new FakeBackend()
    const service = serviceFor('win32', true, backend)
    const states: string[] = []
    const pushed: UpdateStatus[] = []
    service.onChange((status) => {
      states.push(status.state)
      pushed.push(status)
    })

    const available = await service.check()
    expect(available.state).toBe('available')
    expect(available.canDownload).toBe(true)

    const downloaded = await service.download()
    expect(downloaded.state).toBe('downloaded')
    expect(downloaded.progress?.percent).toBe(100)
    expect(downloaded.canInstall).toBe(true)

    service.install()
    expect(backend.installs).toBe(1)
    expect(states).toContain('checking')
    expect(states).toContain('available')
    expect(states).toContain('downloading')
    expect(states).toContain('downloaded')
    expect(
      pushed.some(
        (status) =>
          status.state === 'downloading' &&
          status.progress?.percent === 50 &&
          status.progress.transferred === 500 &&
          status.progress.total === 1000,
      ),
    ).toBe(true)
  })

  it('is notify-only on macOS', async () => {
    const backend = new FakeBackend()
    const service = serviceFor('darwin', true, backend)

    const status = await service.check()
    expect(status.state).toBe('manual')
    expect(status.canDownload).toBe(false)
    expect(status.canInstall).toBe(false)
    await expect(service.download()).rejects.toMatchObject({ code: 'UPDATE_UNAVAILABLE' })
    expectUpdateErrorCode(() => service.install(), 'UPDATE_UNAVAILABLE')

    await service.openRelease()
    expect(backend.opens).toBe(1)
  })

  it('returns UPDATE_FAILED when the release page cannot open', async () => {
    const backend = new FakeBackend()
    backend.openFails = true
    const service = serviceFor('darwin', true, backend)

    await expect(service.openRelease()).rejects.toMatchObject({
      code: 'UPDATE_FAILED',
      message: 'Could not open the release page.',
    })
    expect(logger.error).toHaveBeenCalled()
  })

  it('blocks download while a check is in flight', async () => {
    const backend = new FakeBackend()
    backend.deferred = true
    const service = serviceFor('win32', true, backend)

    const checking = service.check()
    await expect(service.download()).rejects.toMatchObject({ code: 'CONFLICT' })
    backend.finishCheck()
    await checking

    expect(backend.downloads).toBe(0)
  })

  it('records a failed check and returns UPDATE_FAILED', async () => {
    const backend = new FakeBackend()
    backend.checkResult = 'error'
    const service = serviceFor('win32', true, backend)

    await expect(service.check()).rejects.toMatchObject({ code: 'UPDATE_FAILED' })
    expect(service.get().state).toBe('error')
    expect(logger.error).toHaveBeenCalled()
  })

  it('applies the Admin-only channel policy', () => {
    expect(checkAccess({ roles: ['ADMIN'] }, null)?.code).toBe('AUTH_REQUIRED')
    expect(checkAccess({ roles: ['ADMIN'] }, session('CASHIER'))?.code).toBe('FORBIDDEN')
    expect(checkAccess({ roles: ['ADMIN'] }, session('ADMIN'))).toBeNull()
  })
})

describe('install safety gate', () => {
  const ready: UpdateStatus = {
    state: 'downloaded',
    currentVersion: '0.1.0',
    availableVersion: '0.2.0',
    progress: { percent: 100, transferred: 1, total: 1 },
    message: null,
    releaseUrl: 'https://github.com/joon-ov/LocalPOS/releases/latest',
    canDownload: false,
    canInstall: true,
    checkedAt: '2026-12-21T00:00:00.000Z',
  }

  it('refuses install while the cart is not empty', () => {
    expect(installAllowed(ready, 0)).toBe(true)
    expect(installAllowed(ready, 1)).toBe(false)
    expect(installAllowed(null, 0)).toBe(false)
    expect(installAllowed({ ...ready, canInstall: false }, 0)).toBe(false)
  })
})
