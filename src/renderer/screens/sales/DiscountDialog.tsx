import { useId, useState } from 'react'
import type { DiscountType } from '@shared/constants'
import { formatCentavos, parseMoneyToCentavos } from '@shared/money'
import {
  computeCartTotals,
  discountCentavos,
  exceedsDiscountCap,
  formatBasisPoints,
} from '@shared/pricing'
import type { DiscountConfig, TaxConfig } from '@shared/pricing'
import type { SalesTaxConfig } from '@shared/types'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { cn } from '../../lib/cn'

export interface DiscountDialogProps {
  open: boolean
  subtotalCentavos: number
  tax: SalesTaxConfig
  /** Cashier cap in percent; null means unlimited. */
  capPercent: number | null
  initial: DiscountConfig
  onApply: (discount: DiscountConfig) => void
  onClose: () => void
}

function parsePercentToBasisPoints(text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d{1,3}(\.\d{0,2})?$/.test(trimmed)) return null
  const [whole = '0', fraction = ''] = trimmed.split('.')
  const value = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(value) || value < 0 || value > 10_000) return null
  return value
}

function initialText(initial: DiscountConfig): string {
  if (initial.type === 'PERCENT') return formatBasisPoints(initial.value)
  if (initial.type === 'FIXED') return formatCentavos(initial.value, { symbol: false })
  return ''
}

/** Discount modal: percent (2 decimals) or fixed, applied before tax (FR-SALES-20–23). */
export function DiscountDialog({
  open,
  subtotalCentavos,
  tax,
  capPercent,
  initial,
  onApply,
  onClose,
}: DiscountDialogProps) {
  const groupId = useId()
  const [type, setType] = useState<Exclude<DiscountType, 'NONE'>>(
    initial.type === 'NONE' ? 'PERCENT' : initial.type,
  )
  const [valueText, setValueText] = useState(initialText(initial))
  const [touched, setTouched] = useState(false)

  let error: string | null = null
  let value = 0
  if (type === 'PERCENT') {
    const basisPoints = parsePercentToBasisPoints(valueText)
    if (basisPoints === null) {
      error = valueText.trim() === '' ? 'Enter a percentage.' : 'Enter a percentage from 0 to 100.'
    } else {
      value = basisPoints
    }
  } else {
    const centavos = parseMoneyToCentavos(valueText)
    if (centavos === null) {
      error = valueText.trim() === '' ? 'Enter an amount.' : 'Enter an amount like 25.00.'
    } else if (centavos > subtotalCentavos) {
      error = 'The discount cannot exceed the subtotal.'
    } else {
      value = centavos
    }
  }

  const candidate: DiscountConfig = {
    type: value === 0 && type === 'PERCENT' ? 'NONE' : type,
    value: value === 0 && type === 'PERCENT' ? 0 : value,
  }
  const candidateDiscount = discountCentavos(subtotalCentavos, candidate)
  const capExceeded = exceedsDiscountCap(candidateDiscount, subtotalCentavos, capPercent)
  if (!error && capExceeded && capPercent !== null) {
    error = `Discounts above ${capPercent}% need a manager.`
  }

  const preview = computeCartTotals(
    [{ unitPriceCentavos: subtotalCentavos, quantity: 1 }],
    candidate,
    tax as TaxConfig,
  )

  function apply(): void {
    setTouched(true)
    if (error) return
    onApply(candidate)
  }

  return (
    <Modal
      open={open}
      title="Add discount"
      description="Applied to the subtotal before tax."
      onClose={onClose}
      widthClassName="max-w-md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={apply}>Apply discount</Button>
        </>
      }
    >
      <div className="space-y-3">
        <div role="group" aria-label="Discount type" className="grid grid-cols-2 gap-2">
          {(['PERCENT', 'FIXED'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={type === option}
              onClick={() => {
                setType(option)
                setValueText('')
                setTouched(false)
              }}
              className={cn(
                'h-10 rounded-md border text-sm font-semibold transition-colors',
                type === option
                  ? 'border-brand-700 bg-brand-700 text-white'
                  : 'border-line bg-surface text-ink-600 hover:border-brand-500 hover:text-brand-700',
              )}
            >
              {option === 'PERCENT' ? 'Percent' : 'Fixed amount'}
            </button>
          ))}
        </div>

        <TextField
          label={type === 'PERCENT' ? 'Discount percent' : 'Discount amount (₱)'}
          id={`${groupId}-value`}
          value={valueText}
          onChange={(event) => {
            setValueText(event.target.value)
            setTouched(true)
          }}
          placeholder={type === 'PERCENT' ? '5' : '0.00'}
          inputMode="decimal"
          error={touched && error ? error : undefined}
          helper={
            capPercent !== null
              ? `Cashier limit: ${capPercent}% of the subtotal.`
              : 'No limit for your role.'
          }
          autoFocus
        />

        <div className="rounded-md border border-line bg-canvas px-3 py-2 text-sm">
          <div className="flex items-baseline justify-between text-ink-600">
            <span>Discount</span>
            <span className="tabular-nums">−{formatCentavos(candidateDiscount)}</span>
          </div>
          <div className="mt-1 flex items-baseline justify-between font-semibold text-ink-900">
            <span>New total</span>
            <span className="text-lg tabular-nums">{formatCentavos(preview.totalCentavos)}</span>
          </div>
        </div>
      </div>
    </Modal>
  )
}
