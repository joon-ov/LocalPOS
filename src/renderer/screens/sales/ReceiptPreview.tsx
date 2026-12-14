import type { ReceiptDTO, ReceiptFormat } from '@shared/receipt'
import { Button } from '../../components/ui/Button'
import { ReceiptDocument } from '../../components/receipt/ReceiptDocument'
import type { CompletedSale } from '../../stores/cart.store'

export interface ReceiptPreviewProps {
  draft: ReceiptDTO
  lastSale: CompletedSale | null
  exporting: ReceiptFormat | null
  onExport: (format: ReceiptFormat) => void
}

/**
 * RIGHT column: live draft / final receipt (feature 07, ui-design §6.5).
 * After a sale the panel also owns the digital save actions; there is no print
 * action anywhere.
 */
export function ReceiptPreview({
  draft,
  lastSale,
  exporting,
  onExport,
}: ReceiptPreviewProps) {
  const receipt = lastSale ? lastSale.receipt : draft

  return (
    <section
      aria-label="Receipt preview"
      className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-card"
    >
      <header className="flex shrink-0 items-center justify-between border-b border-line px-3 py-2.5">
        <h3 className="text-sm font-semibold text-ink-900">Receipt</h3>
      </header>

      <div className="min-h-0 flex-1">
        <ReceiptDocument dto={receipt} />
      </div>

      {lastSale ? (
        <div className="shrink-0 border-t border-line p-2.5">
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              loading={exporting === 'pdf'}
              disabled={exporting !== null}
              onClick={() => onExport('pdf')}
            >
              Save PDF
            </Button>
            <Button
              variant="secondary"
              size="sm"
              fullWidth
              loading={exporting === 'png'}
              disabled={exporting !== null}
              onClick={() => onExport('png')}
            >
              Save PNG
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
