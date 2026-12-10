import { useState } from 'react'
import type { FormEvent } from 'react'
import { validateNewPassword } from '@shared/password-policy'
import { changePasswordInputSchema } from '@shared/schemas'
import { landingRoute, useSessionStore } from '../stores/session.store'
import { useAppStore } from '../stores/app.store'
import { toast } from '../stores/toast.store'
import { api, ApiError } from '../lib/api'
import { validate } from '../lib/validation'
import { AuthLayout } from '../components/auth/AuthLayout'
import { Button } from '../components/ui/Button'
import { TextField } from '../components/ui/TextField'

const MIN_PASSWORD_LENGTH = 8

export function ChangePasswordScreen({ forced = false }: { forced?: boolean }) {
  const session = useSessionStore((state) => state.session)
  const setSession = useSessionStore((state) => state.setSession)
  const showLogin = useSessionStore((state) => state.showLogin)
  const info = useAppStore((state) => state.info)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (!session) return null

  const currentUser = session.user

  function clearError(field: string): void {
    setErrors((previous) => {
      if (!previous[field]) return previous
      const next = { ...previous }
      delete next[field]
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (submitting) return

    const input = {
      ...(forced ? {} : { currentPassword }),
      newPassword,
      confirmPassword,
    }
    const fieldErrors = validate(changePasswordInputSchema, input)

    const policyError = validateNewPassword(newPassword, {
      minLength: MIN_PASSWORD_LENGTH,
      username: currentUser.username,
      storeName: info?.storeName,
      ...(forced ? {} : { currentPassword }),
    })
    if (!fieldErrors.newPassword && policyError) fieldErrors.newPassword = policyError

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors)
      return
    }

    setSubmitting(true)
    setServerError(null)

    try {
      const updated = await api.changePassword(input)
      setSession(updated)
      window.location.hash = `#${landingRoute(updated)}`
      toast.success('Password updated.')
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.code === 'VALIDATION_ERROR' && caught.fields) setErrors(caught.fields)
        else setServerError(caught.message)
      } else {
        setServerError('The password could not be changed. See the app log.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSignOut(): Promise<void> {
    try {
      await api.logout()
    } finally {
      showLogin(null)
    }
  }

  const card = (
    <div className="rounded-xl bg-surface p-8 shadow-pop">
      <h1 className="text-xl font-bold tracking-tight text-brand-900">
        {forced ? 'Set a new password' : 'Change password'}
      </h1>
      <p className="mt-1 text-sm text-ink-600">
        {forced
          ? 'Your account requires a new password before you can continue.'
          : 'Enter your current password and choose a new one.'}
      </p>

      <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        {!forced && (
          <TextField
            label="Current password"
            type="password"
            revealable
            autoComplete="current-password"
            autoFocus
            value={currentPassword}
            error={errors.currentPassword}
            onChange={(event) => {
              setCurrentPassword(event.target.value)
              clearError('currentPassword')
            }}
          />
        )}
        <TextField
          label="New password"
          type="password"
          revealable
          autoComplete="new-password"
          autoFocus={forced}
          value={newPassword}
          error={errors.newPassword}
          helper={`At least ${MIN_PASSWORD_LENGTH} characters.`}
          onChange={(event) => {
            setNewPassword(event.target.value)
            clearError('newPassword')
          }}
        />
        <TextField
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          error={errors.confirmPassword}
          onChange={(event) => {
            setConfirmPassword(event.target.value)
            clearError('confirmPassword')
          }}
        />

        <div aria-live="polite">
          {serverError && (
            <p role="alert" className="text-sm font-medium text-danger">
              {serverError}
            </p>
          )}
        </div>

        <Button type="submit" size="lg" fullWidth loading={submitting}>
          {submitting ? 'Saving…' : forced ? 'Update password and continue' : 'Update password'}
        </Button>
      </form>

      {forced && (
        <Button variant="ghost" fullWidth className="mt-3" onClick={handleSignOut}>
          Sign out instead
        </Button>
      )}
    </div>
  )

  if (forced) return <AuthLayout>{card}</AuthLayout>

  return (
    <div className="mx-auto max-w-[420px] pt-4">
      <Button
        variant="ghost"
        size="sm"
        className="mb-3"
        onClick={() => {
          window.location.hash = `#${landingRoute(session)}`
        }}
      >
        ← Back
      </Button>
      {card}
    </div>
  )
}
