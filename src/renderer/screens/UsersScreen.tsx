import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { ROLE_LABELS } from '@shared/constants'
import type { Role } from '@shared/constants'
import type { UserListItem } from '@shared/types'
import { api, ApiError } from '../lib/api'
import { useSessionStore } from '../stores/session.store'
import { useToastStore } from '../stores/toast.store'
import { cn } from '../lib/cn'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Field, inputClasses, selectClasses } from '../components/ui/Field'
import { Modal } from '../components/ui/Modal'

type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE'
type RoleFilter = 'ALL' | Role

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%'
  const pick = (s: string) => s[Math.floor(Math.random() * s.length)]
  const base = [pick('ABCDEFGHJKLMNPQRSTUVWXYZ'), pick('abcdefghijkmnopqrstuvwxyz'), pick('23456789'), pick('!@#$%')]
  for (let i = 0; i < 10; i++) base.push(pick(chars))
  return base.sort(() => Math.random() - 0.5).join('')
}

function formatLastLogin(value: string | null): string {
  if (!value) return 'Never'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleString()
}

export function UsersScreen() {
  const session = useSessionStore((s) => s.session)
  const toast = useToastStore((s) => s.push)
  const [rows, setRows] = useState<UserListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL')

  const [createOpen, setCreateOpen] = useState(false)
  const [editUser, setEditUser] = useState<UserListItem | null>(null)
  const [resetUser, setResetUser] = useState<UserListItem | null>(null)
  const [toggleUser, setToggleUser] = useState<UserListItem | null>(null)
  const [busy, setBusy] = useState(false)

  const [createForm, setCreateForm] = useState({
    fullName: '',
    username: '',
    role: 'CASHIER' as Role,
    password: '',
    confirmPassword: '',
  })
  const [editForm, setEditForm] = useState({ fullName: '', role: 'CASHIER' as Role })
  const [resetForm, setResetForm] = useState({ password: '', confirmPassword: '' })
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  async function load() {
    setLoading(true)
    try {
      const data = await api.usersList({ query, role: roleFilter, status: statusFilter })
      setRows(data)
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not load users.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleFilter, statusFilter])

  // simple debounce for query
  useEffect(() => {
    const t = setTimeout(() => void load(), 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  const activeAdminCount = useMemo(
    () => rows.filter((u) => u.role === 'ADMIN' && u.isActive).length,
    [rows],
  )

  function openCreate() {
    setFormError(null)
    setFieldErrors({})
    setCreateForm({ fullName: '', username: '', role: 'CASHIER', password: generateTempPassword(), confirmPassword: '' })
    setCreateForm((f) => ({ ...f, confirmPassword: f.password }))
    setCreateOpen(true)
  }

  function openEdit(u: UserListItem) {
    setFormError(null)
    setFieldErrors({})
    setEditForm({ fullName: u.fullName, role: u.role })
    setEditUser(u)
  }

  function openReset(u: UserListItem) {
    setFormError(null)
    setFieldErrors({})
    const pw = generateTempPassword()
    setResetForm({ password: pw, confirmPassword: pw })
    setResetUser(u)
  }

  function applyApiError(err: unknown, fallback: string) {
    if (err instanceof ApiError) {
      setFormError(err.message)
      setFieldErrors(err.fields ?? {})
    } else {
      setFormError(fallback)
    }
  }

  async function submitCreate(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setFormError(null)
    setFieldErrors({})
    try {
      await api.usersCreate(createForm)
      toast('success', 'User created.')
      setCreateOpen(false)
      await load()
    } catch (err) {
      applyApiError(err, 'Could not create user.')
    } finally {
      setBusy(false)
    }
  }

  async function submitEdit(e: FormEvent) {
    e.preventDefault()
    if (!editUser) return
    setBusy(true)
    setFormError(null)
    setFieldErrors({})
    try {
      await api.usersUpdate({ userId: editUser.id, fullName: editForm.fullName, role: editForm.role })
      toast('success', 'User updated.')
      setEditUser(null)
      await load()
    } catch (err) {
      applyApiError(err, 'Could not update user.')
    } finally {
      setBusy(false)
    }
  }

  async function submitReset(e: FormEvent) {
    e.preventDefault()
    if (!resetUser) return
    setBusy(true)
    setFormError(null)
    setFieldErrors({})
    try {
      await api.usersResetPassword({
        userId: resetUser.id,
        password: resetForm.password,
        confirmPassword: resetForm.confirmPassword,
      })
      toast('success', `Password reset for ${resetUser.username}. They must change it at next sign-in.`)
      setResetUser(null)
      await load()
    } catch (err) {
      applyApiError(err, 'Could not reset password.')
    } finally {
      setBusy(false)
    }
  }

  async function confirmToggle() {
    if (!toggleUser) return
    setBusy(true)
    try {
      await api.usersSetActive({ userId: toggleUser.id, isActive: !toggleUser.isActive })
      toast('success', toggleUser.isActive ? 'User deactivated.' : 'User activated.')
      setToggleUser(null)
      await load()
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not update user.')
    } finally {
      setBusy(false)
    }
  }

  const isSelf = (u: UserListItem) => session?.user.id === u.id
  const isLastActiveAdmin = (u: UserListItem) => u.role === 'ADMIN' && u.isActive && activeAdminCount <= 1

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-ink-600">Manage staff accounts, roles, and access.</p>
        </div>
        <Button onClick={openCreate}>New user</Button>
      </div>

      <div className="grid gap-3 rounded-xl border border-line bg-surface p-4 md:grid-cols-[1fr_180px_180px_auto]">
        <Field label="Search" htmlFor="user-search">
          <input
            id="user-search"
            className={inputClasses()}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name or username"
          />
        </Field>
        <Field label="Role" htmlFor="user-role-filter">
          <select id="user-role-filter" className={selectClasses()} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}>
            <option value="ALL">All roles</option>
            <option value="ADMIN">Administrator</option>
            <option value="MANAGER">Manager</option>
            <option value="CASHIER">Cashier</option>
          </select>
        </Field>
        <Field label="Status" htmlFor="user-status-filter">
          <select id="user-status-filter" className={selectClasses()} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
            <option value="ALL">All</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </Field>
        <div className="flex items-end">
          <Button variant="secondary" onClick={() => void load()} disabled={loading}>Refresh</Button>
        </div>
      </div>

      <div className="overflow-auto rounded-xl border border-line bg-surface">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-surface-muted text-ink-600">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Username</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Last login</th>
              <th className="px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="px-4 py-6 text-ink-500" colSpan={6}>Loading users...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td className="px-4 py-6 text-ink-500" colSpan={6}>No users found.</td></tr>
            ) : (
              rows.map((u) => {
                const self = isSelf(u)
                const lastAdmin = isLastActiveAdmin(u)
                return (
                  <tr key={u.id} className="border-t border-line align-top">
                    <td className="px-4 py-3">
                      <div className="font-medium text-ink-900">{u.fullName}{self ? <span className="ml-2 text-xs text-ink-500">(You)</span> : null}</div>
                      {u.mustChangePassword && <div className="mt-1 text-xs text-amber-700">Must change password</div>}
                    </td>
                    <td className="px-4 py-3 text-ink-700">{u.username}</td>
                    <td className="px-4 py-3 text-ink-700">{ROLE_LABELS[u.role]}</td>
                    <td className="px-4 py-3">
                      <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', u.isActive ? 'bg-green-50 text-green-700' : 'bg-ink-100 text-ink-600')}>
                        {u.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-600">{formatLastLogin(u.lastLoginAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="secondary" onClick={() => openEdit(u)}>Edit</Button>
                        <Button size="sm" variant="secondary" onClick={() => openReset(u)}>Reset password</Button>
                        <Button
                          size="sm"
                          variant={u.isActive ? 'danger' : 'secondary'}
                          onClick={() => setToggleUser(u)}
                          disabled={self || (lastAdmin && u.isActive)}
                          title={self ? 'You cannot change your own active status.' : lastAdmin && u.isActive ? 'At least one active administrator is required.' : undefined}
                        >
                          {u.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <Modal open={createOpen} title="Create user" onClose={() => !busy && setCreateOpen(false)} footer={null}>
        <form className="space-y-4" onSubmit={submitCreate}>
          {formError && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</div>}
          <Field label="Full name" htmlFor="create-fullName" error={fieldErrors.fullName} required>
            <input id="create-fullName" className={inputClasses(!!fieldErrors.fullName)} value={createForm.fullName} onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })} />
          </Field>
          <Field label="Username" htmlFor="create-username" error={fieldErrors.username} required hint="Letters, numbers, dots, underscores, hyphens.">
            <input id="create-username" className={inputClasses(!!fieldErrors.username)} value={createForm.username} onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })} autoCapitalize="off" autoCorrect="off" />
          </Field>
          <Field label="Role" htmlFor="create-role" error={fieldErrors.role} required>
            <select id="create-role" className={selectClasses(!!fieldErrors.role)} value={createForm.role} onChange={(e) => setCreateForm({ ...createForm, role: e.target.value as Role })}>
              <option value="CASHIER">Cashier</option>
              <option value="MANAGER">Manager</option>
              <option value="ADMIN">Administrator</option>
            </select>
          </Field>
          <Field label="Temporary password" htmlFor="create-password" error={fieldErrors.password} required hint="User must change this at first sign-in.">
            <div className="flex gap-2">
              <input id="create-password" className={inputClasses(!!fieldErrors.password)} value={createForm.password} onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} />
              <Button type="button" variant="secondary" onClick={() => {
                const pw = generateTempPassword()
                setCreateForm((f) => ({ ...f, password: pw, confirmPassword: pw }))
              }}>Generate</Button>
            </div>
          </Field>
          <Field label="Confirm password" htmlFor="create-confirm" error={fieldErrors.confirmPassword} required>
            <input id="create-confirm" className={inputClasses(!!fieldErrors.confirmPassword)} value={createForm.confirmPassword} onChange={(e) => setCreateForm({ ...createForm, confirmPassword: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Creating...' : 'Create user'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!editUser} title="Edit user" onClose={() => !busy && setEditUser(null)} footer={null}>
        <form className="space-y-4" onSubmit={submitEdit}>
          {formError && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</div>}
          <div className="rounded-md bg-surface-muted px-3 py-2 text-sm text-ink-600">Username: <span className="font-medium text-ink-900">{editUser?.username}</span> (cannot be changed)</div>
          <Field label="Full name" htmlFor="edit-fullName" error={fieldErrors.fullName} required>
            <input id="edit-fullName" className={inputClasses(!!fieldErrors.fullName)} value={editForm.fullName} onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })} />
          </Field>
          <Field label="Role" htmlFor="edit-role" error={fieldErrors.role} required>
            <select id="edit-role" className={selectClasses(!!fieldErrors.role)} value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value as Role })}>
              <option value="CASHIER">Cashier</option>
              <option value="MANAGER">Manager</option>
              <option value="ADMIN">Administrator</option>
            </select>
          </Field>
          {editUser && isLastActiveAdmin(editUser) && editForm.role !== 'ADMIN' && (
            <div className="text-sm text-amber-700">This is the last active administrator. Changing the role will be blocked.</div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditUser(null)} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!resetUser} title="Reset password" onClose={() => !busy && setResetUser(null)} footer={null}>
        <form className="space-y-4" onSubmit={submitReset}>
          {formError && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</div>}
          <p className="text-sm text-ink-600">Set a temporary password for <span className="font-medium text-ink-900">{resetUser?.username}</span>. They will be required to change it at next sign-in.</p>
          <Field label="New temporary password" htmlFor="reset-password" error={fieldErrors.password} required>
            <div className="flex gap-2">
              <input id="reset-password" className={inputClasses(!!fieldErrors.password)} value={resetForm.password} onChange={(e) => setResetForm({ ...resetForm, password: e.target.value })} />
              <Button type="button" variant="secondary" onClick={() => { const pw = generateTempPassword(); setResetForm({ password: pw, confirmPassword: pw }) }}>Generate</Button>
            </div>
          </Field>
          <Field label="Confirm password" htmlFor="reset-confirm" error={fieldErrors.confirmPassword} required>
            <input id="reset-confirm" className={inputClasses(!!fieldErrors.confirmPassword)} value={resetForm.confirmPassword} onChange={(e) => setResetForm({ ...resetForm, confirmPassword: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setResetUser(null)} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Resetting...' : 'Reset password'}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!toggleUser}
        title={toggleUser?.isActive ? 'Deactivate user' : 'Activate user'}
        message={toggleUser?.isActive
          ? `Deactivate ${toggleUser.fullName}? They will no longer be able to sign in.`
          : `Activate ${toggleUser?.fullName}? They will be able to sign in again.`}
        confirmLabel={toggleUser?.isActive ? 'Deactivate' : 'Activate'}
        cancelLabel="Cancel"
        tone={toggleUser?.isActive ? 'danger' : 'primary'}
        onConfirm={() => void confirmToggle()}
        onCancel={() => !busy && setToggleUser(null)}
      />
    </div>
  )
}
