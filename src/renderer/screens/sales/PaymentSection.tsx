import type { RefObject } from 'react'
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from '@shared/constants'
import type { PaymentMethod } from '@shared/constants'
import { formatCentavos } from '@shared/money'
import { quickCashAmounts } from '@shared/pricing'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { cn } from '../../lib/cn'

export interface PaymentSectionProps {
  method: PaymentMethod
  onMethodChange: (method: PaymentMethod) => void
  tenderedText: string
  onTenderedTextChange: (value: string) => void
  reference: string
  onReferenceChange: (value: string) => void
  totalCentavos: number
  changeCentavos: number | null
  amountError: string | null
  referenceError: string | null
  submitting: boolean
  canComplete: boolean
  onComplete: () => void
  onClear: () => void
  canClear: boolean
  cashInputRef: RefObject<HTMLInputElement | null>
  /** Focused by F4 when the active method has no amount field. */
  sectionRef?: RefObject<HTMLElement | null>
  onAddDiscount: () => void
  onRemoveDiscount: () => void
  discountApplied: boolean
  discountLabelText: string | null
  capPercent: number | null
}

/** Payment block, positioned below the cart inside the center column (FR-SALES-02). */
export function PaymentSection({
  method,
  onMethodChange,
  tenderedText,
  onTenderedTextChange,
  reference,
  onReferenceChange,
  totalCentavos,
  changeCentavos,
  amountError,
  referenceError,
  submitting,
  canComplete,
  onComplete,
  onClear,
  canClear,
  cashInputRef,
  sectionRef,
  onAddDiscount,
  onRemoveDiscount,
  discountApplied,
  discountLabelText,
  capPercent,
}: PaymentSectionProps) {
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label="Payment"
      className="shrink-0 rounded-lg border border-line bg-surface p-3 shadow-card focus:outline-none"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink-900">Payment</h3>
        {discountApplied ? (
          <div className="flex items-center gap-2">
            <span className="max-w-[10rem] truncate text-xs font-medium text-brand-700">
              {discountLabelText}
            </span>
            <button
              type="button"
              onClick={onRemoveDiscount}
              className="text-xs font-semibold text-danger underline-offset-2 hover:underline"
            >
              Remove
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onAddDiscount}
            disabled={totalCentavos <= 0}
            className="text-xs font-semibold text-brand-700 underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-ink-400"
          >
            Add discount
          </button>
        )}
      </div>

      {capPercent !== null ? (
        <p className="mt-0.5 text-[11px] text-ink-400">Cashier limit: {capPercent}%</p>
      ) : null}

      <div
        role="group"
        aria-label="Payment method"
        className="mt-2 grid grid-cols-2 gap-1.5"
      >
        {PAYMENT_METHODS.map((methodOption) => (
          <button
            key={methodOption}
            type="button"
            onClick={() => onMethodChange(methodOption)}
            aria-pressed={method === methodOption}
            className={cn(
              'h-9 rounded-md border px-2 text-xs font-semibold transition-colors duration-150',
              method === methodOption
                ? 'border-brand-700 bg-brand-700 text-white'
                : 'border-line bg-surface text-ink-600 hover:border-brand-500 hover:text-brand-700',
            )}
          >
            {PAYMENT_METHOD_LABELS[methodOption]}
          </button>
        ))}
      </div>

      {method === 'CASH' ? (
        <div className="mt-2 space-y-1.5">
          <TextField
            label="Cash tendered"
            inputRef={cashInputRef}
            value={tenderedText}
            onChange={(event) => onTenderedTextChange(event.target.value)}
            placeholder="0.00"
            inputMode="decimal"
            error={amountError ?? undefined}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && canComplete && !submitting) {
                event.preventDefault()
                onComplete()
              }
            }}
          />
          <div className="flex flex-wrap gap-1">
            {quickCashAmounts(totalCentavos).map((quick) => (
              <button
                key={quick.label}
                type="button"
                onClick={() =>
                  onTenderedTextChange(formatCentavos(quick.amountCentavos, { symbol: false }))
                }
                className="rounded-full border border-line px-2 py-0.5 text-[11px] font-semibold text-ink-600 transition-colors hover:border-brand-500 hover:text-brand-700"
              >
                {quick.label}
              </button>
            ))}
          </div>
          <div className="flex items-baseline justify-between rounded-md bg-brand-50 px-2.5 py-1.5">
            <span className="text-xs font-medium text-brand-800">Change</span>
            <span
              className="text-sm font-bold tabular-nums text-brand-900"
              data-testid="cash-change"
            >
              {changeCentavos === null ? '—' : formatCentavos(changeCentavos)}
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-2">
          <TextField
            label="Reference (optional)"
            value={reference}
            onChange={(event) => onReferenceChange(event.target.value)}
            placeholder="e.g. 1234 5678 9012"
            maxLength={40}
            error={referenceError ?? undefined}
            helper={referenceError ? undefined : 'Recorded manually — not processed.'}
          />
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={onClear}
          disabled={!canClear || submitting}
          className="shrink-0"
        >
          Clear
        </Button>
        <Button
          fullWidth
          size="lg"
          loading={submitting}
          disabled={!canComplete}
          onClick={onComplete}
        >
          Complete Sale · {formatCentavos(totalCentavos)}
        </Button>
      </div>
    </section>
  )
}
