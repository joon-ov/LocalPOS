import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { HashRouter } from 'react-router-dom'
import { useAppStore } from '../stores/app.store'
import { useCartStore } from '../stores/cart.store'
import { landingRoute, useSessionStore } from '../stores/session.store'
import { useUpdateStore } from '../stores/update.store'
import { api, isBridgeAvailable } from '../lib/api'
import { Spinner } from '../components/ui/Spinner'
import { ToastViewport } from '../components/ui/ToastViewport'
import { LoginScreen } from '../screens/LoginScreen'
import { SetupScreen } from '../screens/SetupScreen'
import { ChangePasswordScreen } from '../screens/ChangePasswordScreen'
import { MinSizeOverlay } from './MinSizeOverlay'
import { AppShell } from './AppShell'
import { SCREEN_TITLES } from './navigation'

function knownHash(hash: string): boolean {
  if (!hash.startsWith('#')) return false
  const path = hash.slice(1)
  return Object.prototype.hasOwnProperty.call(SCREEN_TITLES, path)
}

export function App() {
  const phase = useSessionStore((state) => state.phase)
  const session = useSessionStore((state) => state.session)
  const [fatal, setFatal] = useState<string | null>(null)

  // The cart is memory-only (FR-SALES-19): a forced end of the session drops it.
  useEffect(() => {
    if (phase !== 'authenticated') useCartStore.getState().clear()
  }, [phase])

  useEffect(() => {
    let cancelled = false

    async function boot(): Promise<void> {
      if (!isBridgeAvailable()) {
        setFatal('The application bridge is unavailable. Open the app through Electron.')
        return
      }

      try {
        const [info, onboarding] = await Promise.all([api.appInfo(), api.onboardingStatus()])
        if (cancelled) return
        useAppStore.getState().setInfo(info)

        if (onboarding.needsSetup) {
          useSessionStore.getState().requireSetup()
          return
        }

        const current = await api.session()
        if (cancelled) return

        if (current) {
          if (!knownHash(window.location.hash)) {
            window.location.hash = `#${landingRoute(current)}`
          }
          useSessionStore.getState().setSession(current)
        } else {
          useSessionStore.getState().showLogin(null)
        }
      } catch (error) {
        if (cancelled) return
        setFatal(
          error instanceof Error ? error.message : 'The application could not start. See the log.',
        )
      }
    }

    void boot()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!isBridgeAvailable()) return

    return api.onSessionEvent((event) => {
      const store = useSessionStore.getState()
      if (event.type === 'LOCKED') {
        store.showLogin(
          event.reason === 'IDLE' ? 'Session locked due to inactivity.' : 'Session locked.',
        )
        return
      }
      store.showLogin(
        event.reason === 'DISABLED'
          ? 'Your account was deactivated. Please contact an administrator.'
          : 'You have been signed out.',
      )
    })
  }, [])

  useEffect(() => {
    if (!isBridgeAvailable()) return
    return api.onUpdateStatus((event) => {
      useUpdateStore.getState().setStatus(event.status)
    })
  }, [])

  let content: ReactNode

  if (fatal) {
    content = (
      <div className="flex min-h-full items-center justify-center bg-canvas p-10">
        <div role="alert" className="max-w-md rounded-lg border border-danger/30 bg-surface p-6">
          <h1 className="text-lg font-semibold text-danger">POS System could not start</h1>
          <p className="mt-2 text-sm text-ink-600">{fatal}</p>
          <p className="mt-3 text-xs text-ink-400">See the application log for details.</p>
        </div>
      </div>
    )
  } else if (phase === 'booting') {
    content = (
      <div className="flex min-h-full items-center justify-center bg-canvas text-brand-700">
        <div className="flex flex-col items-center gap-3">
          <Spinner className="h-7 w-7" />
          <p className="text-sm font-medium text-ink-600">Starting POS System…</p>
        </div>
      </div>
    )
  } else if (phase === 'setup') {
    content = <SetupScreen />
  } else if (phase === 'anonymous' || !session) {
    content = <LoginScreen />
  } else if (session.mustChangePassword) {
    content = <ChangePasswordScreen forced />
  } else {
    content = (
      <HashRouter>
        <AppShell />
      </HashRouter>
    )
  }

  return (
    <>
      <ToastViewport />
      {content}
      <MinSizeOverlay />
    </>
  )
}
