import { useEffect, useState } from 'react'
import type { InventoryReconcileResult } from '@shared/types'
import { api, ApiError } from '../../lib/api'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'
import { CheckIcon } from '../../components/ui/icons'

export interface ReconcileDialogProps {
  open: boolean
  onClose: () => void
}

/**
 * FR-INV-12 / FR-INV-13: read-only comparison of every tracked product's cached
 * balance with its ledger sum. Admin only; a mismatch is an incident, not a
 * button, so no repair action is offered.
 */
export function ReconcileDialog({ open, onClose }: ReconcileDialogProps) {
  return (
    <Modal
      open={open}
      title="Reconcile stock ledger"
      description="Compares every tracked product's stored balance with the sum of its movements."
      onClose={onClose}
      widthClassName="max-w-2xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {/* Mounting the report on open gives it a fresh request each time. */}
      {open && <ReconcileReport />}
    </Modal>
  )
}

function ReconcileReport() {
  const [result, setResult] = useState<InventoryReconcileResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    api
      .inventoryReconcile()
      .then((data) => {
        if (!cancelled) setResult(data)
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof ApiError ? caught.message : 'The ledger could not be checked.')
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return (
      <p role="alert" className="py-4 text-sm text-danger">
        {error}
      </p>
    )
  }

  if (!result) {
    return (
      <div className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-ink-600">
        <Spinner /> Checking the ledger…
      </div>
    )
  }

  if (result.mismatches.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success/10 text-success">
          <CheckIcon className="h-6 w-6" />
        </div>
        <p className="text-base font-semibold text-brand-900">
          All stock balances match the ledger.
        </p>
        <p className="text-sm text-ink-600">
          Checked {result.checked} tracked {result.checked === 1 ? 'product' : 'products'}.
        </p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-md border border-warning/40 bg-warning/10 px-4 py-3">
        <p className="text-sm font-semibold text-warning">
          {result.mismatches.length}{' '}
          {result.mismatches.length === 1 ? 'product does' : 'products do'} not match the ledger.
        </p>
        <p className="mt-1 text-sm text-ink-600">
          This report is read-only. Do not adjust stock to hide the difference — contact support
          and investigate the ledger.
        </p>
      </div>
      <div className="overflow-x-auto rounded-md border border-line">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line bg-canvas text-left text-xs uppercase tracking-wide text-ink-400">
              <th className="px-4 py-2.5 font-semibold">Product</th>
              <th className="px-4 py-2.5 text-right font-semibold">Stored balance</th>
              <th className="px-4 py-2.5 text-right font-semibold">Ledger sum</th>
              <th className="px-4 py-2.5 text-right font-semibold">Difference</th>
            </tr>
          </thead>
          <tbody>
            {result.mismatches.map((mismatch) => (
              <tr key={mismatch.productId} className="border-b border-line last:border-0">
                <td className="px-4 py-2.5 font-medium text-ink-900">{mismatch.name}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-ink-900">
                  {mismatch.stockQty}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-ink-900">
                  {mismatch.ledgerSum}
                </td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-danger">
                  {mismatch.stockQty - mismatch.ledgerSum > 0 ? '+' : '−'}
                  {Math.abs(mismatch.stockQty - mismatch.ledgerSum)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-600">
        Checked {result.checked} tracked {result.checked === 1 ? 'product' : 'products'}.
      </p>
    </div>
  )
}
