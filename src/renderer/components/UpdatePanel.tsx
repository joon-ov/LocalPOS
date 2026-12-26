import { useEffect, useState } from 'react'
import type { UpdateState } from '@shared/types'
import { api, ApiError } from '../lib/api'
import { useCartStore, cartCount } from '../stores/cart.store'
import { useToastStore } from '../stores/toast.store'
import { installAllowed } from '../lib/update'
import { useUpdateStore } from '../stores/update.store'
import { Button } from './ui/Button'
import { ConfirmDialog } from './ui/ConfirmDialog'

const STATE_LABELS: Record<UpdateState, string> = {
  unavailable: 'Updates are only available in the installed app.',
  checking: 'Checking for updates…',
  'up-to-date': 'You are on the latest version.',
  available: 'A newer version is available.',
  manual: 'A newer version is available. Open the release page to install it.',
  downloading: 'Downloading update…',
  downloaded: 'Update downloaded. Restart to install it.',
  error: 'The update check failed. You can try again.',
}

/** R-12 panel. Rendered only on the Admin Settings screen. */
export function UpdatePanel() {
  const status = useUpdateStore((state) => state.status)
  const setStatus = useUpdateStore((state) => state.setStatus)
  const toast = useToastStore((state) => state.push)
  const lines = useCartStore((state) => cartCount(state.lines))
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmInstall, setConfirmInstall] = useState(false)

  useEffect(() => {
    if (status) return
    let cancelled = false
    void api
      .updatesStatus()
      .then((next) => {
        if (!cancelled) setStatus(next)
      })
      .catch(() => {
        // The main process logs the failure; this panel stays usable.
      })
    return () => {
      cancelled = true
    }
  }, [setStatus, status])

  async function run(action: 'check' | 'download' | 'openRelease'): Promise<void> {
    setBusy(action)
    try {
      const result = action === 'check' ? await api.updatesCheck() : undefined
      const downloaded = action === 'download' ? await api.updatesDownload() : undefined
      if (action === 'openRelease') {
        await api.updatesOpenRelease()
        toast('info', 'Opening the release page in your browser.')
        return
      }
      setStatus((result ?? downloaded)!)
    } catch (error) {
      toast('error', error instanceof ApiError ? error.message : 'The update action failed.')
    } finally {
      setBusy(null)
    }
  }

  async function install(): Promise<void> {
    setConfirmInstall(false)
    setBusy('install')
    try {
      await api.updatesInstall()
    } catch (error) {
      toast('error', error instanceof ApiError ? error.message : 'Could not install the update.')
      setBusy(null)
    }
  }

  const canCheck = !busy && status?.state !== 'checking' && status?.state !== 'downloading'
  const canDownload = status?.canDownload === true && !busy
  const canInstall = installAllowed(status, lines) && !busy
  const showRelease = status?.state === 'manual' || status?.state === 'available'

  return (
    <section className="rounded-xl border border-line bg-surface p-5">
      <h3 className="text-base font-semibold text-ink-900">Application update</h3>
      <p className="mt-1 text-sm text-ink-600">
        Current version {status?.currentVersion ?? '—'}
        {status?.availableVersion && ` · Available ${status.availableVersion}`}
      </p>
      <p className="mt-2 text-sm text-ink-800" aria-live="polite">
        {status ? STATE_LABELS[status.state] : 'Loading update status…'}
      </p>

      {status?.progress && status.state === 'downloading' && (
        <div className="mt-3" role="progressbar" aria-valuenow={Math.round(status.progress.percent)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full rounded-full bg-brand-600 transition-[width] duration-150"
              style={{ width: `${Math.min(100, Math.max(0, status.progress.percent))}%` }}
            />
          </div>
          <p className="mt-1 text-xs tabular-nums text-ink-500">
            {Math.round(status.progress.percent)}%
          </p>
        </div>
      )}

      {status?.message && status.state === 'error' && (
        <p className="mt-2 text-sm text-danger">{status.message}</p>
      )}

      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => void run('check')} disabled={!canCheck}>
          {busy === 'check' ? 'Checking…' : 'Check now'}
        </Button>
        {status?.canDownload && (
          <Button onClick={() => void run('download')} disabled={!canDownload}>
            {busy === 'download' ? 'Downloading…' : 'Download update'}
          </Button>
        )}
        {showRelease && (
          <Button variant="secondary" onClick={() => void run('openRelease')} disabled={busy === 'openRelease'}>
            Open release page
          </Button>
        )}
        {status?.canInstall && (
          <Button onClick={() => setConfirmInstall(true)} disabled={!canInstall}>
            Restart to install
          </Button>
        )}
      </div>

      {status?.canInstall && lines > 0 && (
        <p className="mt-2 text-xs text-amber-700">Finish or clear the current sale before restarting.</p>
      )}

      <ConfirmDialog
        open={confirmInstall}
        title="Install update"
        message="The app will close and install the update, then reopen automatically. Make sure the current sale is finished."
        confirmLabel="Restart now"
        onConfirm={() => void install()}
        onCancel={() => setConfirmInstall(false)}
        loading={busy === 'install'}
      />
    </section>
  )
}
