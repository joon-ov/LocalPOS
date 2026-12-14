import { formatCentavos } from '@shared/money'
import {
  receiptTaxLabel,
  type ReceiptDTO,
  type ReceiptItem,
  type ReceiptStatus,
  type ReceiptVoid,
} from '@shared/receipt'
import { Badge } from '../ui/Badge'
import { cn } from '../../lib/cn'

const STATUS_TONES: Record<ReceiptStatus, 'neutral' | 'success' | 'danger'> = {
  DRAFT: 'neutral',
  PAID: 'success',
  VOIDED: 'danger',
}

function storeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '₱'
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function formatTimestamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function AmountRow({
  label,
  value,
  emphasis = false,
}: {
  label: string
  value: string
  emphasis?: boolean
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-3',
        emphasis
          ? 'border-t border-dashed border-line pt-2 text-base font-bold text-ink-900'
          : 'text-xs text-ink-600',
      )}
    >
      <span className={emphasis ? 'text-sm font-semibold' : undefined}>{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="shrink-0">{label}</span>
      <span className="min-w-0 truncate text-right text-ink-900 tabular-nums">{value}</span>
    </div>
  )
}

function ReceiptLineRow({ item }: { item: ReceiptItem }) {
  return (
    <li className="flex items-start gap-2 py-1">
      <span className="w-6 shrink-0 text-right text-xs font-semibold tabular-nums text-brand-700">
        {item.quantity}×
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 break-words text-xs leading-snug text-ink-900" title={item.name}>
          {item.name}
        </p>
        {item.quantity > 1 ? (
          <p className="text-[10px] tabular-nums text-ink-400">
            {formatCentavos(item.unitPriceCentavos)} each
          </p>
        ) : null}
      </div>
      <span className="shrink-0 text-xs font-medium tabular-nums text-ink-900">
        {formatCentavos(item.lineTotalCentavos)}
      </span>
    </li>
  )
}

function VoidNote({ voidInfo }: { voidInfo: ReceiptVoid }) {
  return (
    <div className="mt-2 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11px] text-danger">
      <p className="font-bold uppercase tracking-wide">Voided</p>
      {voidInfo.reason ? <p className="mt-0.5 text-ink-900">Reason: {voidInfo.reason}</p> : null}
      <p className="mt-0.5 text-ink-600">
        By {voidInfo.byName} · {formatTimestamp(voidInfo.at)}
      </p>
    </div>
  )
}

export interface ReceiptDocumentProps {
  dto: ReceiptDTO
  /** `panel` scrolls the item list; `export` renders the full flow at 380 px. */
  variant?: 'panel' | 'export'
}

/**
 * The single receipt renderer used by the live preview, the final receipt and
 * the exported document (FR-RCPT-17). Everything comes from the DTO; blank
 * store fields are omitted and a missing logo becomes a typographic header.
 */
export function ReceiptDocument({ dto, variant = 'panel' }: ReceiptDocumentProps) {
  const isExport = variant === 'export'
  const totals = dto.totals

  return (
    <article
      aria-label="Receipt"
      className={cn(
        'flex min-h-0 flex-col bg-surface text-ink-900',
        isExport ? 'w-[380px] px-5 py-4' : 'h-full',
      )}
    >
      <div className={cn(isExport ? '' : 'min-h-0 flex-1 overflow-y-auto px-4 py-3')}>
        <header className="flex flex-col items-center text-center">
          {dto.store.logoDataUrl ? (
            <img
              src={dto.store.logoDataUrl}
              alt={dto.store.name}
              className="h-12 w-12 object-contain"
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-700 text-sm font-bold text-white">
              {storeInitials(dto.store.name)}
            </div>
          )}
          <p className="mt-1.5 text-sm font-bold uppercase tracking-wide text-ink-900">
            {dto.store.name}
          </p>
          {dto.store.address ? (
            <p className="text-[11px] leading-snug text-ink-600">{dto.store.address}</p>
          ) : null}
          {dto.store.contact ? (
            <p className="text-[11px] leading-snug text-ink-600">{dto.store.contact}</p>
          ) : null}
          {dto.store.tin ? (
            <p className="text-[11px] leading-snug text-ink-600">TIN {dto.store.tin}</p>
          ) : null}
        </header>

        <div className="mt-3 border-y border-dashed border-line py-2 text-[11px] text-ink-600">
          <div className="flex items-center justify-between gap-2">
            <span>Receipt</span>
            <span className="font-mono font-semibold text-ink-900">{dto.receiptNo}</span>
          </div>
          <DetailRow label="Date" value={formatTimestamp(dto.createdAt)} />
          <DetailRow label="Cashier" value={dto.cashierName} />
          <div className="flex items-center justify-between gap-2">
            <span>Status</span>
            <Badge tone={STATUS_TONES[dto.status]}>{dto.status}</Badge>
          </div>
        </div>

        {dto.items.length === 0 ? (
          <div className="my-4 rounded-md border border-dashed border-line px-3 py-6 text-center text-xs text-ink-400">
            No items yet.
          </div>
        ) : (
          <ul className="py-2" aria-label="Receipt lines">
            {dto.items.map((item, index) => (
              <ReceiptLineRow key={`${item.sku}-${index}`} item={item} />
            ))}
          </ul>
        )}
      </div>

      <div
        className={cn(
          'shrink-0',
          isExport ? 'mt-2' : 'border-t border-line bg-brand-50/40 px-4 py-3',
        )}
      >
        <div className="space-y-1">
          <AmountRow label="Subtotal" value={formatCentavos(totals.subtotalCentavos)} />
          <AmountRow
            label={totals.discountCentavos > 0 ? totals.discountLabel : 'Discount'}
            value={
              totals.discountCentavos > 0
                ? `−${formatCentavos(totals.discountCentavos)}`
                : formatCentavos(0)
            }
          />
          <AmountRow
            label={receiptTaxLabel(totals)}
            value={formatCentavos(totals.taxCentavos)}
          />
          <AmountRow label="Total" value={formatCentavos(totals.totalCentavos)} emphasis />
        </div>

        <div className="mt-2 space-y-1 border-t border-dashed border-line pt-2 text-[11px] text-ink-600">
          <div className="flex items-center justify-between gap-2">
            <span>Payment</span>
            <span className="font-medium text-ink-900">{dto.payment.methodLabel}</span>
          </div>
          {dto.payment.method === 'CASH' ? (
            <>
              <DetailRow
                label="Tendered"
                value={
                  dto.payment.amountTenderedCentavos === null
                    ? '—'
                    : formatCentavos(dto.payment.amountTenderedCentavos)
                }
              />
              <div className="flex justify-between gap-2">
                <span>Change</span>
                <span className="font-semibold text-ink-900 tabular-nums">
                  {dto.payment.changeCentavos === null
                    ? '—'
                    : formatCentavos(dto.payment.changeCentavos)}
                </span>
              </div>
            </>
          ) : dto.payment.reference ? (
            <div className="flex justify-between gap-2">
              <span>Reference</span>
              <span className="break-all text-right font-mono text-ink-900">
                {dto.payment.reference}
              </span>
            </div>
          ) : null}
        </div>

        {dto.void ? <VoidNote voidInfo={dto.void} /> : null}

        <div className="mt-2 border-t border-dashed border-line pt-2 text-center text-[10px] leading-snug text-ink-600">
          {dto.footer ? <p className="italic">{dto.footer}</p> : null}
          <p className="mt-0.5">This is a digital receipt.</p>
        </div>
      </div>
    </article>
  )
}
