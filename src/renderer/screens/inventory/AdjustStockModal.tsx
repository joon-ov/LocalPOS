import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ADJUSTMENT_TYPES } from '@shared/constants'
import type { AdjustmentType } from '@shared/constants'
import {
  ADJUSTMENT_OPTION_LABELS,
  MOVEMENT_REASON_MAX_LENGTH,
  adjustmentQuantityError,
  previewAdjustment,
  reasonError,
  signedDelta,
} from '@shared/inventory'
import type { AdjustStockResult, StockRow } from '@shared/types'
import { api, ApiError } from '../../lib/api'
import { cn } from '../../lib/cn'
import { toast } from '../../stores/toast.store'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { TextField } from '../../components/ui/TextField'

export interface AdjustStockModalProps {
  open: boolean
  row: StockRow | null
  onClose: () => void
  onSaved: (result: AdjustStockResult) => void
}

function parseQuantity(text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isSafeInteger(value) ? value : null
}

function quantityInputError(text: string): string | null {
  if (text.trim() === '') return 'Enter a quantity.'
  return parseQuantity(text) === null ? 'Enter a whole number.' : null
}

/** FR-INV-05/06/07: add, remove or set the counted quantity with a live preview. */
export function AdjustStockModal({ open, row, onClose, onSaved }: AdjustStockModalProps) {
  const [type, setType] = useState<AdjustmentType>('ADJUSTMENT_IN')
  const [quantityText, setQuantityText] = useState('')
  const [reason, setReason] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setType('ADJUSTMENT_IN')
    setQuantityText('')
    setReason('')
    setFieldErrors({})
    setFormError(null)
    setSaving(false)
  }, [open, row?.productId])

  const quantity = parseQuantity(quantityText)
  const quantityIssue =
    quantity === null ? quantityInputError(quantityText) : adjustmentQuantityError(type, row?.stockQty ?? 0, quantity)
  const reasonIssue = reasonError(reason)
  const preview =
    row && quantity !== null && !quantityIssue
      ? previewAdjustment(type, row.stockQty, quantity)
      : null
  const canSubmit = row !== null && quantity !== null && !quantityIssue && !reasonIssue && !saving

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!row || quantity === null || quantityIssue || reasonIssue) {
      setFieldErrors({
        ...(quantityIssue ? { quantity: quantityIssue } : {}),
        ...(reasonIssue ? { reason: reasonIssue } : {}),
      })
      return
    }

    setSaving(true)
    setFormError(null)
    try {
      const result = await api.inventoryAdjust({
        productId: row.productId,
        type,
        quantity,
        reason: reason.trim(),
        expectedStock: row.stockQty,
      })
      toast.success(
        `Stock updated: ${result.movement.productName} ${result.movement.stockBefore} → ${result.movement.stockAfter}`,
      )
      onSaved(result)
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.fields) setFieldErrors(caught.fields)
        if (caught.code === 'CONFLICT') {
          // The screen re-reads the stock levels; the manager reviews the new quantity.
          toast.error(caught.message)
          onClose()
          return
        }
        setFormError(caught.message)
      } else {
        setFormError('Stock was not changed. Please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  if (!row) return null

  return (
    <Modal
      open={open}
      title="Adjust stock"
      description={`${row.name} · ${row.sku} · ${row.stockQty} on hand`}
      onClose={onClose}
      widthClassName="max-w-lg"
      dismissable={!saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="adjust-stock-form" loading={saving} disabled={!canSubmit}>
            Save adjustment
          </Button>
        </>
      }
    >
      <form id="adjust-stock-form" className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
        <Select
          label="Adjustment type"
          value={type}
          onChange={(event) => {
            setType(event.target.value as AdjustmentType)
            setFieldErrors((previous) => ({ ...previous, quantity: '' }))
            setFormError(null)
          }}
        >
          {ADJUSTMENT_TYPES.map((option) => (
            <option key={option} value={option}>
              {ADJUSTMENT_OPTION_LABELS[option]}
            </option>
          ))}
        </Select>

        <TextField
          label={type === 'CORRECTION' ? 'Counted quantity' : 'Quantity'}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={quantityText}
          error={fieldErrors.quantity || undefined}
          helper={
            type === 'CORRECTION'
              ? 'The absolute quantity counted on hand.'
              : 'A positive whole number.'
          }
          onChange={(event) => {
            setQuantityText(event.target.value)
            setFieldErrors((previous) => ({ ...previous, quantity: '' }))
            setFormError(null)
          }}
        />

        <div className="rounded-md border border-line bg-canvas px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">New stock</p>
          {preview ? (
            <p className="mt-1 flex flex-wrap items-baseline gap-2 text-lg font-semibold text-brand-900">
              <span className="tabular-nums">{row.stockQty}</span>
              <span aria-hidden="true" className="text-ink-400">
                →
              </span>
              <span className="tabular-nums">{preview.newStock}</span>
              <span
                className={cn(
                  'text-sm font-semibold tabular-nums',
                  preview.delta > 0
                    ? 'text-success'
                    : preview.delta < 0
                      ? 'text-danger'
                      : 'text-ink-400',
                )}
              >
                ({signedDelta(preview.delta)})
              </span>
            </p>
          ) : (
            <p className="mt-1 text-sm text-ink-600">
              {quantityText.trim() === '' ? 'Enter a quantity to preview.' : quantityIssue}
            </p>
          )}
          {type === 'CORRECTION' && (
            <p className="mt-2 text-xs text-ink-600">
              Sets the counted quantity; the difference is recorded as a movement.
            </p>
          )}
        </div>

        <TextField
          label="Reason"
          value={reason}
          maxLength={MOVEMENT_REASON_MAX_LENGTH}
          error={fieldErrors.reason || undefined}
          helper={`${reason.trim().length}/${MOVEMENT_REASON_MAX_LENGTH} · At least 3 characters.`}
          onChange={(event) => {
            setReason(event.target.value)
            setFieldErrors((previous) => ({ ...previous, reason: '' }))
            setFormError(null)
          }}
        />

        {formError && (
          <p role="alert" className="text-sm text-danger">
            {formError}
          </p>
        )}
      </form>
    </Modal>
  )
}
