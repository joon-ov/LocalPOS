import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useAppStore } from '../stores/app.store'
import { landingRoute, useSessionStore } from '../stores/session.store'
import { api, ApiError } from '../lib/api'
import { AuthLayout } from '../components/auth/AuthLayout'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/TextField'
import { Spinner } from '../components/ui/Spinner'

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds))
  const minutes = Math.floor(safe / 60)
  return `${minutes}:${String(safe % 60).padStart(2, '0')}`
}

export function LoginScreen() {
  const info = useAppStore((state) => state.info)
  const notice = useSessionStore((state) => state.notice)
  const clearNotice = useSessionStore((state) => state.clearNotice)
  const setSession = useSessionStore((state) => state.setSession)

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [shakeKey, setShakeKey] = useState(0)
  const [lockedUntil, setLockedUntil] = useState<number | null>(null)
  const [remaining, setRemaining] = useState(0)

  const passwordRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!lockedUntil) {
      setRemaining(0)
      return
    }
    const tick = (): void => {
      const seconds = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000))
      setRemaining(seconds)
      if (seconds <= 0) {
        setLockedUntil(null)
        setError(null)
      }
    }
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [lockedUntil])

  useEffect(() => {
    if (shakeKey > 0) passwordRef.current?.focus()
  }, [shakeKey])

  const locked = remaining > 0
  const lockMessage = locked ? `Too many attempts. Try again in ${formatCountdown(remaining)}.` : null
  const displayError = lockMessage ?? error

  function clearField(field: string): void {
    setFieldErrors((previous) => {
      const next = { ...previous }
      delete next[field]
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (submitting || locked) return

    clearNotice()

    const nextErrors: Record<string, string> = {}
    if (!username.trim()) nextErrors.username = 'Enter your username.'
    if (!password) nextErrors.password = 'Enter your password.'
    setFieldErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.username) document.getElementById('login-username')?.focus()
      else passwordRef.current?.focus()
      return
    }

    setSubmitting(true)
    setError(null)

    try {
      const session = await api.login({ username, password })
      window.location.hash = `#${landingRoute(session)}`
      setSession(session)
    } catch (caught) {
      setPassword('')
      setShakeKey((value) => value + 1)

      if (caught instanceof ApiError) {
        if (caught.code === 'AUTH_LOCKED') {
          const seconds = caught.retryAfterSeconds ?? 60
          setLockedUntil(Date.now() + seconds * 1000)
          setRemaining(seconds)
        } else if (caught.code === 'VALIDATION_ERROR' && caught.fields) {
          setFieldErrors(caught.fields)
        } else {
          setError(caught.message)
        }
      } else {
        setError('Sign-in is unavailable right now. See the app log.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <div
        key={shakeKey}
        className={`rounded-xl bg-surface p-8 shadow-pop ${shakeKey > 0 ? 'animate-shake' : ''}`}
      >
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-700 text-2xl font-semibold text-white">
            ₱
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-brand-900">
            {info?.storeName ?? 'POS System'}
          </h1>
          <p className="mt-1 text-sm text-ink-600">Sign in to continue</p>
        </div>

        {notice && (
          <div
            role="status"
            className="mt-5 rounded-md border border-info/30 bg-info/5 px-3 py-2 text-sm text-info"
          >
            {notice}
          </div>
        )}

        <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
          <TextField
            id="login-username"
            label="Username"
            autoComplete="username"
            autoFocus
            value={username}
            error={fieldErrors.username}
            onChange={(event) => {
              setUsername(event.target.value)
              if (fieldErrors.username) clearField('username')
            }}
          />
          <TextField
            id="login-password"
            label="Password"
            type="password"
            revealable
            autoComplete="current-password"
            value={password}
            error={fieldErrors.password}
            inputRef={passwordRef}
            onChange={(event) => {
              setPassword(event.target.value)
              if (fieldErrors.password) clearField('password')
            }}
          />

          <div aria-live="polite" className="min-h-[1.25rem]">
            {displayError && (
              <p role="alert" className="text-sm font-medium text-danger">
                {displayError}
              </p>
            )}
          </div>

          <Button type="submit" size="lg" fullWidth loading={submitting} disabled={locked}>
            {submitting ? 'Signing in…' : locked ? `Try again in ${formatCountdown(remaining)}` : 'Sign in'}
          </Button>
        </form>

        {submitting && (
          <p className="mt-3 flex items-center justify-center gap-2 text-xs text-ink-400">
            <Spinner className="h-3 w-3" /> Verifying credentials…
          </p>
        )}
      </div>
    </AuthLayout>
  )
}
