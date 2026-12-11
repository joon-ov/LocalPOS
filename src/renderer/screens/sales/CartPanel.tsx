import { useState } from 'react'
import type { CartLine } from '@shared/cart'
import { formatCentavos } from '@shared/money'
import { ProductImage } from '../../components/ProductImage'
import { Badge } from '../../components/ui/Badge'
import { cn } from '../../lib/cn'
import { PlusIcon, TrashIcon } from '../../components/ui/icons'

export interface CartPanelProps {
  lines: readonly CartLine[]
  itemCount: number
  subtotalCentavos: number
  discountCentavos: number
  taxCentavos: number
  totalCentavos: number
  discountLabelText: string | null
  taxLabelText: string
  /** Per-product errors from a failed finalize (e.g. insufficient stock). */
  lineErrors?: Record<string, string>
  onIncrement: (productId: string) => void
  onDecrement: (productId: string) => void
  onQuantityText: (productId: string, text: string) => string | null
  onRemove: (productId: string) => void
}

function QuantityInput({
  line,
  onCommit,
}: {
  line: CartLine
  onCommit: (text: string) => string | null
}) {
  const [draft, setDraft] = useState(String(line.quantity))
  const [error, setError] = useState<string | null>(null)
  const [syncedQuantity, setSyncedQuantity] = useState(line.quantity)

  // Adjust local state during render when the line changes (stepper, undo, reconcile).
  if (syncedQuantity !== line.quantity) {
    setSyncedQuantity(line.quantity)
    setDraft(String(line.quantity))
    setError(null)
  }

  function commit(): void {
    const message = onCommit(draft)
    if (message) {
      setError(message)
      setDraft(String(line.quantity))
    } else {
      setError(null)
    }
  }

  return (
    <div className="flex min-w-0 flex-col">
      <input
        type="text"
        inputMode="numeric"
        value={draft}
        aria-label={`Quantity for ${line.name}`}
        onChange={(event) => {
          setDraft(event.target.value)
          if (error) setError(null)
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
        }}
        className={cn(
          'h-7 w-12 rounded border bg-surface px-1 text-center text-sm font-semibold tabular-nums text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-100',
          error ? 'border-danger' : 'border-line focus:border-brand-600',
        )}
      />
      {error ? (
        <p role="alert" className="mt-0.5 max-w-[12rem] text-[10px] leading-tight text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function TotalsRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between text-sm">
      <span className="text-ink-600">{label}</span>
      <span className="tabular-nums text-ink-900">{value}</span>
    </div>
  )
}

/** CENTER column cart list and totals (feature 03 §4.3). */
export function CartPanel({
  lines,
  itemCount,
  subtotalCentavos,
  discountCentavos,
  taxCentavos,
  totalCentavos,
  discountLabelText,
  taxLabelText,
  lineErrors,
  onIncrement,
  onDecrement,
  onQuantityText,
  onRemove,
}: CartPanelProps) {
  return (
    <section
      aria-label="Shopping cart"
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-card"
    >
      <header className="flex shrink-0 items-center justify-between border-b border-line px-3 py-2.5">
        <h3 className="text-sm font-semibold text-ink-900">Current Order</h3>
        <Badge tone={itemCount > 0 ? 'info' : 'neutral'}>{itemCount}</Badge>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {lines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-4 text-center">
            <p className="text-sm font-medium text-ink-900">Cart is empty</p>
            <p className="text-xs text-ink-600">Pick a product to start an order.</p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {lines.map((line) => {
              const maxed = line.tracked
                ? line.quantity >= line.stockAvailable
                : line.quantity >= 999
              return (
                <li key={line.productId} className="flex items-start gap-2 px-3 py-2">
                  <ProductImage
                    imagePath={line.imagePath}
                    thumbPath={line.thumbPath}
                    name={line.name}
                    className="h-10 w-10 shrink-0"
                    rounded="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-sm font-medium text-ink-900">{line.name}</p>
                      <p className="shrink-0 text-sm font-semibold tabular-nums text-ink-900">
                        {formatCentavos(line.unitPriceCentavos * line.quantity)}
                      </p>
                    </div>
                    <p className="text-[11px] text-ink-600">
                      {formatCentavos(line.unitPriceCentavos)} each
                    </p>
                    {lineErrors?.[line.productId] ? (
                      <p role="alert" className="mt-0.5 text-[11px] font-medium text-danger">
                        {lineErrors[line.productId]}
                      </p>
                    ) : null}

                    <div className="mt-1 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDecrement(line.productId)}
                        disabled={line.quantity <= 1}
                        aria-label={`Decrease quantity of ${line.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded border border-line text-base font-bold text-ink-600 transition-colors hover:border-brand-500 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        −
                      </button>
                      <QuantityInput
                        line={line}
                        onCommit={(text) => onQuantityText(line.productId, text)}
                      />
                      <button
                        type="button"
                        onClick={() => onIncrement(line.productId)}
                        disabled={maxed}
                        aria-label={`Increase quantity of ${line.name}`}
                        className="flex h-7 w-7 items-center justify-center rounded border border-line text-ink-600 transition-colors hover:border-brand-500 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <PlusIcon className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemove(line.productId)}
                        aria-label={`Remove ${line.name}`}
                        className="ml-auto flex h-7 w-7 items-center justify-center rounded text-ink-400 transition-colors hover:bg-danger/10 hover:text-danger"
                      >
                        <TrashIcon className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div className="shrink-0 border-t border-line bg-canvas/60 px-3 py-2.5">
        <div className="space-y-1">
          <TotalsRow label="Subtotal" value={formatCentavos(subtotalCentavos)} />
          <TotalsRow
            label={discountLabelText ?? 'Discount'}
            value={discountCentavos > 0 ? `−${formatCentavos(discountCentavos)}` : formatCentavos(0)}
          />
          <TotalsRow label={taxLabelText} value={formatCentavos(taxCentavos)} />
        </div>
        <div className="mt-2 flex items-baseline justify-between border-t border-line pt-2">
          <span className="text-sm font-semibold text-ink-900">Grand Total</span>
          <span
            className="text-2xl font-bold tabular-nums text-brand-900"
            data-testid="grand-total"
          >
            {formatCentavos(totalCentavos)}
          </span>
        </div>
      </div>
    </section>
  )
}
