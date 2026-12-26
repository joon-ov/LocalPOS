import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { DiagnosticsDTO, InventoryReconcileResult, SettingsDTO } from '@shared/types'
import { api, ApiError } from '../lib/api'
import { useAppStore } from '../stores/app.store'
import { useToastStore } from '../stores/toast.store'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { StoreLogo } from '../components/ui/StoreLogo'
import { UpdatePanel } from '../components/UpdatePanel'
import { Field, inputClasses, selectClasses, textareaClasses } from '../components/ui/Field'
import { Modal } from '../components/ui/Modal'

type FormState = {
  store: SettingsDTO['store']
  taxEnabled: boolean
  taxRatePercent: string
  taxInclusive: boolean
  maxCashierDiscountPercent: string
  lowStockThresholdDefault: string
  lockoutAttempts: string
  lockoutSeconds: string
  minPasswordLength: string
  idleLockMinutes: string
}

function dtoToForm(s: SettingsDTO): FormState {
  return {
    store: { ...s.store },
    taxEnabled: s.tax.enabled,
    taxRatePercent: (s.tax.rateBp / 100).toString(),
    taxInclusive: s.tax.inclusive,
    maxCashierDiscountPercent: String(s.pos.maxCashierDiscountPercent),
    lowStockThresholdDefault: String(s.pos.lowStockThresholdDefault),
    lockoutAttempts: String(s.security.lockoutAttempts),
    lockoutSeconds: String(s.security.lockoutSeconds),
    minPasswordLength: String(s.security.minPasswordLength),
    idleLockMinutes: String(s.security.idleLockMinutes),
  }
}

function fmtMoney(cents: number): string {
  return `₱${(cents / 100).toFixed(2)}`
}

function computeTaxExample(rateBp: number, enabled: boolean, inclusive: boolean) {
  const net = 10000
  if (!enabled || rateBp <= 0) return { net, tax: 0, gross: net }
  if (inclusive) {
    const gross = net
    const netPart = Math.round((gross * 10000) / (10000 + rateBp))
    return { net: netPart, tax: gross - netPart, gross }
  }
  const tax = Math.round((net * rateBp) / 10000)
  return { net, tax, gross: net + tax }
}

export function SettingsScreen() {
  const toast = useToastStore((s) => s.push)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<FormState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [diagnostics, setDiagnostics] = useState<DiagnosticsDTO | null>(null)
  const [diagOpen, setDiagOpen] = useState(false)
  const [reconcile, setReconcile] = useState<InventoryReconcileResult | null>(null)
  const [reconcileOpen, setReconcileOpen] = useState(false)
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false)
  const [restoreWordPromptOpen, setRestoreWordPromptOpen] = useState(false)
  const [restoreWord, setRestoreWord] = useState('')
  const [busyAction, setBusyAction] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    try {
      const s = await api.settingsGet()
      setForm(dtoToForm(s))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load settings.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const liveRateBp = useMemo(() => {
    if (!form) return 0
    const n = Number(form.taxRatePercent)
    if (!Number.isFinite(n) || n < 0) return 0
    return Math.round(n * 100)
  }, [form])

  const example = useMemo(() => {
    if (!form) return null
    return computeTaxExample(liveRateBp, form.taxEnabled, form.taxInclusive)
  }, [form, liveRateBp])

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))
  }
  function setStore<K extends keyof FormState['store']>(key: K, value: FormState['store'][K]) {
    setForm((prev) => (prev ? { ...prev, store: { ...prev.store, [key]: value } } : prev))
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!form) return
    setSaving(true)
    setError(null)
    setFieldErrors({})
    try {
      const payload = {
        store: {
          name: form.store.name,
          address: form.store.address,
          contact: form.store.contact,
          tin: form.store.tin,
          logoPath: form.store.logoPath || null,
          receiptFooter: form.store.receiptFooter,
        },
        tax: {
          enabled: form.taxEnabled,
          ratePercent: form.taxRatePercent.trim(),
          inclusive: form.taxInclusive,
        },
        pos: {
          maxCashierDiscountPercent: Number(form.maxCashierDiscountPercent),
          lowStockThresholdDefault: Number(form.lowStockThresholdDefault),
        },
        security: {
          lockoutAttempts: Number(form.lockoutAttempts),
          lockoutSeconds: Number(form.lockoutSeconds),
          minPasswordLength: Number(form.minPasswordLength),
          idleLockMinutes: Number(form.idleLockMinutes),
        },
      }
      const saved = await api.settingsUpdate(payload)
      setForm(dtoToForm(saved))
      try {
        useAppStore.getState().setInfo(await api.appInfo())
      } catch {
        // Best-effort header refresh; settings were already saved.
      }
      toast('success', 'Settings saved.')
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message)
        setFieldErrors(err.fields ?? {})
      } else {
        setError(err instanceof Error ? err.message : 'Could not save settings.')
      }
    } finally {
      setSaving(false)
    }
  }

  async function pickLogo() {
    if (!form) return
    setBusyAction('logo')
    try {
      const res = await api.settingsPickLogo()
      if (!res.cancelled) {
        setStore('logoPath', res.imagePath)
        toast('success', 'Logo imported. Save settings to apply it.')
      }
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not import logo.')
    } finally {
      setBusyAction(null)
    }
  }

  async function doBackup() {
    setBusyAction('backup')
    try {
      const res = await api.settingsBackupCreate()
      toast('success', `Backup created: ${res.folderPath}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backup failed.'
      if ((err as ApiError).code !== 'CANCELLED') toast('error', msg)
    } finally {
      setBusyAction(null)
    }
  }

  async function doRestore() {
    setRestoreWordPromptOpen(false)
    setRestoreWord('')
    setBusyAction('restore')
    try {
      const res = await api.settingsRestore()
      toast('success', `Backup restored. Restarting… (${res.preRestoreCopyPath})`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Restore failed.'
      if ((err as ApiError).code !== 'CANCELLED') toast('error', msg)
    } finally {
      setBusyAction(null)
    }
  }

  async function runReconcile() {
    setBusyAction('reconcile')
    try {
      const res = await api.settingsReconcileInventory()
      setReconcile(res)
      setReconcileOpen(true)
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not reconcile inventory.')
    } finally {
      setBusyAction(null)
    }
  }

  async function loadDiagnostics() {
    setBusyAction('diagnostics')
    try {
      const d = await api.settingsDiagnostics()
      setDiagnostics(d)
      setDiagOpen(true)
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Could not load diagnostics.')
    } finally {
      setBusyAction(null)
    }
  }

  async function copyDiagnostics() {
    if (!diagnostics) return
    const text = JSON.stringify(diagnostics, null, 2)
    try {
      await navigator.clipboard.writeText(text)
      toast('success', 'Diagnostics copied.')
    } catch {
      toast('error', 'Could not copy diagnostics.')
    }
  }

  if (loading || !form) {
    return <div className="text-sm text-ink-600">Loading settings...</div>
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-ink-600">Configure store details, tax, security, and data operations. Changes apply to future sales only where noted.</p>
      </div>

      {error && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

      <form className="space-y-6" onSubmit={save}>
        <section className="rounded-xl border border-line bg-surface p-5">
          <h3 className="text-base font-semibold text-ink-900">Store profile</h3>
          <p className="mt-1 text-sm text-ink-600">Shown on receipts and the app header. Receipt header uses current settings (data rows remain unchanged).</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Store name" htmlFor="store-name" required error={fieldErrors['store.name']}>
              <input id="store-name" className={inputClasses(!!fieldErrors['store.name'])} value={form.store.name} onChange={(e) => setStore('name', e.target.value)} />
            </Field>
            <Field label="Contact" htmlFor="store-contact" error={fieldErrors['store.contact']}>
              <input id="store-contact" className={inputClasses(!!fieldErrors['store.contact'])} value={form.store.contact} onChange={(e) => setStore('contact', e.target.value)} />
            </Field>
            <Field label="Address" htmlFor="store-address" error={fieldErrors['store.address']}>
              <textarea id="store-address" className={textareaClasses(!!fieldErrors['store.address'])} rows={3} value={form.store.address} onChange={(e) => setStore('address', e.target.value)} />
            </Field>
            <div className="space-y-4">
              <Field label="TIN" htmlFor="store-tin" error={fieldErrors['store.tin']} hint="Optional.">
                <input id="store-tin" className={inputClasses(!!fieldErrors['store.tin'])} value={form.store.tin} onChange={(e) => setStore('tin', e.target.value)} />
              </Field>
              <div>
                <span className="mb-1 block text-sm font-medium text-ink-800">Logo</span>
                <div className="flex items-center gap-3">
                  <div className="h-14 w-14 overflow-hidden rounded-md border border-line bg-surface-muted">
                    <StoreLogo
                      logoPath={form.store.logoPath}
                      storeName={form.store.name}
                      className="h-full w-full text-base"
                    />
                  </div>
                  <Button type="button" variant="secondary" onClick={() => void pickLogo()} disabled={busyAction === 'logo'}>
                    {busyAction === 'logo' ? 'Importing...' : 'Upload logo'}
                  </Button>
                  {form.store.logoPath && (
                    <Button type="button" variant="ghost" onClick={() => setStore('logoPath', '')}>Remove</Button>
                  )}
                </div>
                <p className="mt-1 text-xs text-ink-500">PNG, JPG, or WebP. Max 2 MB, 4000 px per side.</p>
              </div>
            </div>
            <div className="md:col-span-2">
              <Field label="Receipt footer" htmlFor="store-footer" error={fieldErrors['store.receiptFooter']} hint="Up to 3 lines.">
                <textarea id="store-footer" className={textareaClasses(!!fieldErrors['store.receiptFooter'])} rows={3} value={form.store.receiptFooter} onChange={(e) => setStore('receiptFooter', e.target.value)} />
              </Field>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <h3 className="text-base font-semibold text-ink-900">Tax</h3>
          <p className="mt-1 text-sm text-ink-600">Applies to new sales only. Existing sales keep their stored tax snapshot.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <Field label="Tax enabled" htmlFor="tax-enabled">
              <select id="tax-enabled" className={selectClasses()} value={form.taxEnabled ? 'yes' : 'no'} onChange={(e) => set('taxEnabled', e.target.value === 'yes')}>
                <option value="yes">Enabled</option>
                <option value="no">Disabled</option>
              </select>
            </Field>
            <Field label="Tax rate (%)" htmlFor="tax-rate" error={fieldErrors['tax.ratePercent']} hint="0 to 50. Example: 12 or 12.5">
              <input id="tax-rate" className={inputClasses(!!fieldErrors['tax.ratePercent'])} value={form.taxRatePercent} onChange={(e) => set('taxRatePercent', e.target.value)} inputMode="decimal" />
            </Field>
            <Field label="Tax mode" htmlFor="tax-inclusive">
              <select id="tax-inclusive" className={selectClasses()} value={form.taxInclusive ? 'inclusive' : 'exclusive'} onChange={(e) => set('taxInclusive', e.target.value === 'inclusive')}>
                <option value="exclusive">Exclusive (added on top)</option>
                <option value="inclusive">Inclusive (included in price)</option>
              </select>
            </Field>
          </div>
          {example && (
            <div className="mt-4 rounded-md bg-surface-muted px-4 py-3 text-sm text-ink-700">
              <span className="font-medium text-ink-900">Live example:</span> Net {fmtMoney(example.net)} + Tax {fmtMoney(example.tax)} = Gross {fmtMoney(example.gross)}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <h3 className="text-base font-semibold text-ink-900">POS defaults</h3>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Max cashier discount (%)" htmlFor="max-discount" error={fieldErrors['pos.maxCashierDiscountPercent']} hint="0 blocks all cashier discounts.">
              <input id="max-discount" className={inputClasses(!!fieldErrors['pos.maxCashierDiscountPercent'])} value={form.maxCashierDiscountPercent} onChange={(e) => set('maxCashierDiscountPercent', e.target.value)} inputMode="numeric" />
            </Field>
            <Field label="Default low-stock threshold" htmlFor="low-stock-default" error={fieldErrors['pos.lowStockThresholdDefault']}>
              <input id="low-stock-default" className={inputClasses(!!fieldErrors['pos.lowStockThresholdDefault'])} value={form.lowStockThresholdDefault} onChange={(e) => set('lowStockThresholdDefault', e.target.value)} inputMode="numeric" />
            </Field>
          </div>
        </section>

        <section className="rounded-xl border border-line bg-surface p-5">
          <h3 className="text-base font-semibold text-ink-900">Security</h3>
          <p className="mt-1 text-sm text-ink-600">Password minimum applies to future password changes only.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-4">
            <Field label="Lockout attempts" htmlFor="lockout-attempts" error={fieldErrors['security.lockoutAttempts']}>
              <input id="lockout-attempts" className={inputClasses(!!fieldErrors['security.lockoutAttempts'])} value={form.lockoutAttempts} onChange={(e) => set('lockoutAttempts', e.target.value)} inputMode="numeric" />
            </Field>
            <Field label="Lockout seconds" htmlFor="lockout-seconds" error={fieldErrors['security.lockoutSeconds']}>
              <input id="lockout-seconds" className={inputClasses(!!fieldErrors['security.lockoutSeconds'])} value={form.lockoutSeconds} onChange={(e) => set('lockoutSeconds', e.target.value)} inputMode="numeric" />
            </Field>
            <Field label="Min password length" htmlFor="min-password" error={fieldErrors['security.minPasswordLength']}>
              <input id="min-password" className={inputClasses(!!fieldErrors['security.minPasswordLength'])} value={form.minPasswordLength} onChange={(e) => set('minPasswordLength', e.target.value)} inputMode="numeric" />
            </Field>
            <Field label="Idle lock (minutes)" htmlFor="idle-lock" error={fieldErrors['security.idleLockMinutes']}>
              <input id="idle-lock" className={inputClasses(!!fieldErrors['security.idleLockMinutes'])} value={form.idleLockMinutes} onChange={(e) => set('idleLockMinutes', e.target.value)} inputMode="numeric" />
            </Field>
          </div>
        </section>

        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save settings'}</Button>
        </div>
      </form>

      <section className="rounded-xl border border-line bg-surface p-5">
        <h3 className="text-base font-semibold text-ink-900">Data & maintenance</h3>
        <p className="mt-1 text-sm text-ink-600">Backups include the database and product images. Restore replaces current data and restarts the app.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => void doBackup()} disabled={busyAction === 'backup'}>{busyAction === 'backup' ? 'Creating backup...' : 'Create backup'}</Button>
          <Button variant="danger" onClick={() => setRestoreConfirmOpen(true)} disabled={busyAction === 'restore'}>{busyAction === 'restore' ? 'Restoring...' : 'Restore backup'}</Button>
          <Button variant="secondary" onClick={() => void runReconcile()} disabled={busyAction === 'reconcile'}>{busyAction === 'reconcile' ? 'Checking...' : 'Reconcile inventory'}</Button>
          <Button variant="secondary" onClick={() => void loadDiagnostics()} disabled={busyAction === 'diagnostics'}>{busyAction === 'diagnostics' ? 'Loading...' : 'Diagnostics'}</Button>
        </div>
      </section>

      <UpdatePanel />

      <ConfirmDialog
        open={restoreConfirmOpen}
        title="Restore backup"
        message="Restoring will replace the current database and images. A pre-restore safety copy will be created, then the app will restart. This cannot be undone from inside the app."
        confirmLabel="Continue"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={() => {
          setRestoreConfirmOpen(false)
          // second step: ask for folder & confirm word
          setRestoreWord('')
          setDiagOpen(false)
          setReconcileOpen(false)
          // open custom restore modal by setting a sentinel
          setRestoreWordPromptOpen(true)
        }}
        onCancel={() => setRestoreConfirmOpen(false)}
      />

      <RestoreWordModal
        open={restoreWordPromptOpen}
        word={restoreWord}
        setWord={setRestoreWord}
        busy={busyAction === 'restore'}
        onClose={() => { if (busyAction !== 'restore') { setRestoreWordPromptOpen(false); setRestoreWord('') } }}
        onConfirm={() => void doRestore()}
      />

      <Modal open={diagOpen} title="Diagnostics" onClose={() => setDiagOpen(false)} footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => void copyDiagnostics()}>Copy</Button>
          <Button onClick={() => setDiagOpen(false)}>Close</Button>
        </div>
      }>
        <pre className="max-h-[50vh] overflow-auto rounded-md bg-surface-muted p-3 text-xs text-ink-800 whitespace-pre-wrap">{diagnostics ? JSON.stringify(diagnostics, null, 2) : ''}</pre>
      </Modal>

      <Modal open={reconcileOpen} title="Inventory reconciliation" onClose={() => setReconcileOpen(false)} footer={<div className="flex justify-end"><Button onClick={() => setReconcileOpen(false)}>Close</Button></div>}>
        {reconcile && (
          <div className="space-y-3 text-sm">
            <p className="text-ink-800">Checked <span className="font-medium">{reconcile.checked}</span> tracked products.</p>
            {reconcile.mismatches.length === 0 ? (
              <div className="rounded-md bg-green-50 px-3 py-2 text-green-700">All stock balances match the ledger.</div>
            ) : (
              <div className="space-y-2">
                <div className="rounded-md bg-amber-50 px-3 py-2 text-amber-800">Found {reconcile.mismatches.length} mismatch(es).</div>
                <div className="overflow-auto">
                  <table className="min-w-full text-left text-xs">
                    <thead><tr className="text-ink-500"><th className="py-1 pr-3">Product</th><th className="py-1 pr-3">Stock qty</th><th className="py-1 pr-3">Ledger sum</th></tr></thead>
                    <tbody>
                      {reconcile.mismatches.map((m) => (
                        <tr key={m.productId} className="border-t border-line"><td className="py-1 pr-3">{m.name}</td><td className="py-1 pr-3">{m.stockQty}</td><td className="py-1 pr-3">{m.ledgerSum}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}

function RestoreWordModal({
  open,
  word,
  setWord,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean
  word: string
  setWord: (v: string) => void
  busy: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const canRestore = word === 'RESTORE'
  return (
    <Modal open={open} title="Confirm restore" onClose={onClose} footer={null} dismissable={!busy}>
      <div className="space-y-4">
        <p className="text-sm text-ink-700">Type <span className="font-semibold">RESTORE</span> to continue. You will then choose a backup folder.</p>
        <Field label="Confirmation" htmlFor="restore-word" required>
          <input id="restore-word" className={inputClasses()} value={word} onChange={(e) => setWord(e.target.value)} placeholder="RESTORE" autoCapitalize="characters" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="button" variant="danger" onClick={onConfirm} disabled={!canRestore || busy}>{busy ? 'Restoring...' : 'Choose backup folder'}</Button>
        </div>
      </div>
    </Modal>
  )
}
