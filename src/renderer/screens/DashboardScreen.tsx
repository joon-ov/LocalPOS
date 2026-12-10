import { ROLE_LABELS } from '@shared/constants'
import { useSessionStore } from '../stores/session.store'
import { useAppStore } from '../stores/app.store'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'

export function DashboardScreen() {
  const session = useSessionStore((state) => state.session)
  const info = useAppStore((state) => state.info)

  if (!session) return null

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-900">Dashboard</h1>
        <p className="mt-1 text-sm text-ink-600">
          Overview for {info?.storeName ?? 'your store'}.
        </p>
      </div>

      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-ink-600">Signed in as</p>
            <h2 className="mt-1 text-xl font-semibold text-brand-900">
              Welcome, {session.user.fullName}
            </h2>
            <p className="mt-1 text-sm text-ink-600">
              @{session.user.username} · {ROLE_LABELS[session.user.role]}
            </p>
          </div>
          <Badge tone="info">Foundation build · M1</Badge>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Store</p>
          <p className="mt-2 text-lg font-semibold text-brand-900">{info?.storeName ?? '—'}</p>
          <p className="mt-1 text-sm text-ink-600">Configured during first-run setup.</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Role</p>
          <p className="mt-2 text-lg font-semibold text-brand-900">
            {ROLE_LABELS[session.user.role]}
          </p>
          <p className="mt-1 text-sm text-ink-600">Navigation is filtered by permissions.</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Session</p>
          <p className="mt-2 text-lg font-semibold text-brand-900">Active</p>
          <p className="mt-1 text-sm text-ink-600">
            Locks automatically after the configured idle period.
          </p>
        </Card>
      </div>

      <Card className="p-6">
        <h2 className="text-base font-semibold text-brand-900">What is enabled now</h2>
        <ul className="mt-3 space-y-2 text-sm text-ink-600">
          <li>• First-run setup, login, logout, manual lock and idle lock.</li>
          <li>• Role-based navigation and guarded IPC channels.</li>
          <li>• Change your own password and forced password change.</li>
        </ul>
        <p className="mt-4 text-sm text-ink-600">
          Sales analytics, the product catalogue, inventory, receipts, reports and settings arrive in
          their scheduled milestones. This dashboard shows the M1 foundation only.
        </p>
      </Card>
    </div>
  )
}
