import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { AppInfo } from '@shared/types'

/**
 * M0 placeholder screen.
 *
 * This intentionally does NOT resemble the Sales screen. It exists to prove the
 * full chain works: renderer → preload bridge → typed IPC → services → SQLite.
 * The real app shell, login and navigation arrive in M1.
 */

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; info: AppInfo }
  | { status: 'error'; message: string }

const CHECKLIST = [
  'Electron 45 + React 19 + TypeScript shell, renderer sandboxed',
  'SQLite (node:sqlite) with forward-only migrations and PRAGMAs',
  'Typed IPC with a Result envelope, trusted-sender guard and Zod validation',
  'Immutability triggers on sales, stock ledger and audit log',
  'Vitest (unit/integration) and Playwright (Electron) harness',
]

const UPCOMING = [
  'Onboarding and login',
  'App shell and navigation',
  'Sales, products, inventory',
  'Receipts, history, reports, users, settings',
]

function EnvironmentRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-line py-2 last:border-b-0">
      <span className="text-sm text-muted">{label}</span>
      <span className="max-w-[32rem] truncate text-right font-mono text-sm text-ink" title={value}>
        {value}
      </span>
    </div>
  )
}

function Card({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-6 shadow-sm">
      {children}
    </section>
  )
}

export function App() {
  const [state, setState] = useState<LoadState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false

    async function load(): Promise<void> {
      if (typeof window.pos === 'undefined') {
        setState({
          status: 'error',
          message: 'The preload bridge is unavailable. Open the app through Electron.',
        })
        return
      }

      const result = await window.pos.appInfo()
      if (cancelled) return

      if (result.ok) {
        setState({ status: 'ready', info: result.data })
      } else {
        setState({ status: 'error', message: result.error.message })
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <main className="mx-auto flex min-h-full max-w-5xl flex-col gap-6 px-10 py-12">
      <header className="flex items-center gap-4">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-700 text-2xl font-semibold text-white">
          ₱
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-brand-900">POS System</h1>
            <span className="rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-800">
              M0 · Scaffold
            </span>
          </div>
          <p className="mt-1 text-sm text-muted">
            Foundation milestone. No product features are enabled yet.
          </p>
        </div>
      </header>

      {state.status === 'error' && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <p className="font-semibold">Could not read application status</p>
          <p className="mt-1">{state.message}</p>
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="text-base font-semibold text-brand-900">What this build includes</h2>
          <ul className="mt-4 space-y-3">
            {CHECKLIST.map((item) => (
              <li key={item} className="flex gap-3 text-sm">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700"
                >
                  ✓
                </span>
                <span className="text-ink">{item}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2 className="text-base font-semibold text-brand-900">Environment</h2>
          <div className="mt-3">
            {state.status === 'ready' ? (
              <>
                <EnvironmentRow
                  label="Application"
                  value={`${state.info.appName} ${state.info.appVersion}`}
                />
                <EnvironmentRow label="Schema version" value={String(state.info.schemaVersion)} />
                <EnvironmentRow label="SQLite" value={state.info.sqliteVersion} />
                <EnvironmentRow label="Store profile" value={state.info.storeName} />
                <EnvironmentRow label="Platform" value={state.info.platform} />
                <EnvironmentRow label="Database" value={state.info.dbPath} />
              </>
            ) : (
              <p className="py-6 text-sm text-muted">
                {state.status === 'loading' ? 'Reading environment…' : 'Not available.'}
              </p>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <h2 className="text-base font-semibold text-brand-900">Scheduled next</h2>
        <p className="mt-1 text-sm text-muted">
          One milestone at a time, in the order defined in the implementation plan.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {UPCOMING.map((item) => (
            <span
              key={item}
              className="rounded-full border border-line bg-canvas px-3 py-1 text-xs font-medium text-muted"
            >
              {item}
            </span>
          ))}
        </div>
      </Card>

      <footer className="mt-auto pt-2 text-xs text-muted">
        Offline desktop application · No hardware integration · Payments recorded manually
      </footer>
    </main>
  )
}
