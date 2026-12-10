import { useState } from 'react'
import type { FormEvent } from 'react'
import { validateNewPassword } from '@shared/password-policy'
import { setupInputSchema } from '@shared/schemas'
import type { SetupInput } from '@shared/schemas'
import { useSessionStore } from '../stores/session.store'
import { useAppStore } from '../stores/app.store'
import { toast } from '../stores/toast.store'
import { api, ApiError } from '../lib/api'
import { validate } from '../lib/validation'
import { AuthLayout } from '../components/auth/AuthLayout'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/TextField'
import { ChevronLeftIcon, ChevronRightIcon } from '../components/ui/icons'
import { cn } from '../lib/cn'

const MIN_PASSWORD_LENGTH = 8

function StepDots({ step }: { step: number }) {
  return (
    <div className="flex items-center justify-center gap-2" aria-label={`Step ${step + 1} of 3`}>
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className={cn(
            'h-2 rounded-full transition-all duration-150',
            index === step ? 'w-6 bg-brand-700' : 'w-2 bg-line',
          )}
        />
      ))}
    </div>
  )
}

export function SetupScreen() {
  const setSession = useSessionStore((state) => state.setSession)
  const setStoreName = useAppStore((state) => state.setStoreName)

  const [step, setStep] = useState(0)
  const [store, setStore] = useState({ name: '', address: '', contact: '', tin: '' })
  const [admin, setAdmin] = useState({
    fullName: '',
    username: '',
    password: '',
    confirmPassword: '',
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  function clearError(field: string): void {
    setErrors((previous) => {
      if (!previous[field]) return previous
      const next = { ...previous }
      delete next[field]
      return next
    })
  }

  function next(): void {
    setServerError(null)
    if (step === 1 && !store.name.trim()) {
      setErrors({ 'store.name': 'Store name is required.' })
      return
    }
    setErrors({})
    setStep((value) => Math.min(2, value + 1))
  }

  function back(): void {
    setServerError(null)
    setErrors({})
    setStep((value) => Math.max(0, value - 1))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (submitting) return

    const input: SetupInput = { store: { ...store, name: store.name.trim() }, admin }
    const fieldErrors = validate(setupInputSchema, input)

    const policyError = validateNewPassword(admin.password, {
      minLength: MIN_PASSWORD_LENGTH,
      username: admin.username,
      storeName: store.name,
    })
    if (!fieldErrors['admin.password'] && policyError) {
      fieldErrors['admin.password'] = policyError
    }

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors)
      const first = Object.keys(fieldErrors)[0]
      if (first?.startsWith('store.')) setStep(1)
      else setStep(2)
      return
    }

    setSubmitting(true)
    setServerError(null)

    try {
      const session = await api.createAdmin(input)
      setStoreName(store.name.trim())
      window.location.hash = '#/'
      setSession(session)
      toast.success(`Welcome, ${session.user.fullName}`)
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.code === 'VALIDATION_ERROR' && caught.fields) {
          setErrors(caught.fields)
          if (Object.keys(caught.fields).some((key) => key.startsWith('store.'))) setStep(1)
        } else {
          setServerError(caught.message)
        }
      } else {
        setServerError('Setup could not be completed. See the app log.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout width="max-w-[640px]">
      <div className="rounded-xl bg-surface p-8 shadow-pop">
        <StepDots step={step} />

        {step === 0 && (
          <div className="mt-6">
            <div className="flex flex-col items-center text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-700 text-2xl font-semibold text-white">
                ₱
              </div>
              <h1 className="mt-4 text-xl font-bold tracking-tight text-brand-900">
                Welcome to your POS
              </h1>
              <p className="mt-1 text-sm text-ink-600">
                Set up your store and the first administrator account. This takes a minute.
              </p>
            </div>

            <ul className="mt-6 space-y-3 rounded-md border border-line bg-canvas p-4 text-sm text-ink-600">
              <li>• Runs entirely on this workstation and stores data locally.</li>
              <li>• Records sales, stock and payments — all through this window.</li>
              <li>
                • <strong className="text-ink-900">Does not connect</strong> to scanners, printers, or
                payment terminals.
              </li>
            </ul>

            <Button className="mt-6" size="lg" fullWidth onClick={next} iconRight={<ChevronRightIcon className="h-4 w-4" />}>
              Continue
            </Button>
          </div>
        )}

        {step === 1 && (
          <form
            className="mt-6 flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              next()
            }}
            noValidate
          >
            <div>
              <h1 className="text-xl font-bold tracking-tight text-brand-900">Store profile</h1>
              <p className="mt-1 text-sm text-ink-600">
                This appears on the login screen and on every digital receipt.
              </p>
            </div>

            <TextField
              label="Store name"
              autoFocus
              value={store.name}
              error={errors['store.name']}
              maxLength={80}
              onChange={(event) => {
                setStore((value) => ({ ...value, name: event.target.value }))
                clearError('store.name')
              }}
            />
            <TextField
              label="Address (optional)"
              value={store.address}
              error={errors['store.address']}
              onChange={(event) => setStore((value) => ({ ...value, address: event.target.value }))}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Contact (optional)"
                value={store.contact}
                error={errors['store.contact']}
                onChange={(event) =>
                  setStore((value) => ({ ...value, contact: event.target.value }))
                }
              />
              <TextField
                label="TIN (optional)"
                value={store.tin}
                error={errors['store.tin']}
                onChange={(event) => setStore((value) => ({ ...value, tin: event.target.value }))}
              />
            </div>

            <div className="mt-2 flex items-center justify-between gap-3">
              <Button
                variant="secondary"
                onClick={back}
                iconLeft={<ChevronLeftIcon className="h-4 w-4" />}
              >
                Back
              </Button>
              <Button type="submit" iconRight={<ChevronRightIcon className="h-4 w-4" />}>
                Continue
              </Button>
            </div>
          </form>
        )}

        {step === 2 && (
          <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-brand-900">Administrator</h1>
              <p className="mt-1 text-sm text-ink-600">
                This account has full access. You can add more users later.
              </p>
            </div>

            <TextField
              label="Full name"
              autoFocus
              value={admin.fullName}
              error={errors['admin.fullName']}
              onChange={(event) => {
                setAdmin((value) => ({ ...value, fullName: event.target.value }))
                clearError('admin.fullName')
              }}
            />
            <TextField
              label="Username"
              autoComplete="username"
              value={admin.username}
              error={errors['admin.username']}
              helper="3–32 characters: letters, numbers, dots, underscores or hyphens."
              onChange={(event) => {
                setAdmin((value) => ({ ...value, username: event.target.value }))
                clearError('admin.username')
              }}
            />
            <TextField
              label="Password"
              type="password"
              revealable
              autoComplete="new-password"
              value={admin.password}
              error={errors['admin.password']}
              helper={`At least ${MIN_PASSWORD_LENGTH} characters.`}
              onChange={(event) => {
                setAdmin((value) => ({ ...value, password: event.target.value }))
                clearError('admin.password')
              }}
            />
            <TextField
              label="Confirm password"
              type="password"
              autoComplete="new-password"
              value={admin.confirmPassword}
              error={errors['admin.confirmPassword']}
              onChange={(event) => {
                setAdmin((value) => ({ ...value, confirmPassword: event.target.value }))
                clearError('admin.confirmPassword')
              }}
            />

            <div aria-live="polite">
              {serverError && (
                <p role="alert" className="text-sm font-medium text-danger">
                  {serverError}
                </p>
              )}
            </div>

            <div className="mt-2 flex items-center justify-between gap-3">
              <Button
                variant="secondary"
                onClick={back}
                disabled={submitting}
                iconLeft={<ChevronLeftIcon className="h-4 w-4" />}
              >
                Back
              </Button>
              <Button type="submit" loading={submitting}>
                {submitting ? 'Creating account…' : 'Create account and sign in'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
