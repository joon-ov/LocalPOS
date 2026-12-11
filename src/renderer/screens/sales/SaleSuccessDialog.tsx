import { PAYMENT_METHOD_LABELS } from '@shared/constants'
import { formatCentavos } from '@shared/money'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { CheckIcon } from '../../components/ui/icons'
import type { CompletedSale } from '../../stores/cart.store'

export interface SaleSuccessDialogProps {
  open: boolean
  sale: CompletedSale | null
  /** Clears the dialog and returns the cashier to the search box. */
  onNewSale: () => void
  onClose: () => void
}

/**
 * Post-sale confirmation (FR-SALES-32). "View Receipt" is deferred to Sales
 * History (M6); the immutable receipt already stays visible on the right.
 */
export function SaleSuccessDialog({ open, sale, onNewSale, onClose }: SaleSuccessDialogProps) {
  const change = sale?.result.changeCentavos ?? null

  return (
    <Modal
      open={open && sale !== null}
      title="Sale complete"
      description="The transaction was saved and stock was updated."
      onClose={onClose}
      widthClassName="max-w-md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={onNewSale} autoFocus>
            New Sale
          </Button>
        </>
      }
    >
      {sale ? (
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success/10 text-success">
            <CheckIcon className="h-7 w-7" />
          </div>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-400">
            Receipt
          </p>
          <p className="font-mono text-lg font-bold text-brand-900" data-testid="sale-receipt-no">
            {sale.result.receiptNo}
          </p>

          <dl className="mt-4 w-full space-y-1.5 rounded-md border border-line bg-canvas/60 px-4 py-3 text-sm">
            <div className="flex items-baseline justify-between">
              <dt className="text-ink-600">Items</dt>
              <dd className="font-semibold tabular-nums text-ink-900">{sale.result.itemCount}</dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="text-ink-600">Payment</dt>
              <dd className="font-medium text-ink-900">
                {PAYMENT_METHOD_LABELS[sale.paymentMethod]}
              </dd>
            </div>
            <div className="flex items-baseline justify-between border-t border-line pt-1.5">
              <dt className="font-semibold text-ink-900">Total</dt>
              <dd
                className="text-lg font-bold tabular-nums text-brand-900"
                data-testid="sale-total"
              >
                {formatCentavos(sale.result.totalCentavos)}
              </dd>
            </div>
            {sale.paymentMethod === 'CASH' ? (
              <>
                <div className="flex items-baseline justify-between">
                  <dt className="text-ink-600">Tendered</dt>
                  <dd className="tabular-nums text-ink-900">
                    {sale.amountTenderedCentavos === null
                      ? '—'
                      : formatCentavos(sale.amountTenderedCentavos)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between">
                  <dt className="font-semibold text-ink-900">Change</dt>
                  <dd
                    className="text-lg font-bold tabular-nums text-success"
                    data-testid="sale-change"
                  >
                    {change === null ? '—' : formatCentavos(change)}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>

          <p className="mt-3 text-xs text-ink-600">
            Press <kbd className="rounded border border-line px-1">Enter</kbd> for a new sale.
          </p>
        </div>
      ) : null}
    </Modal>
  )
}
