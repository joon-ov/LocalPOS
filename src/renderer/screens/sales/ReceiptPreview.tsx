import type { PaymentMethod } from '@shared/constants'
import { PAYMENT_METHOD_LABELS } from '@shared/constants'
import type { CartLine } from '@shared/cart'
import { formatCentavos } from '@shared/money'
import { computeCartTotals, discountCentavos, discountLabel, taxLabel } from '@shared/pricing'
import type { DiscountConfig, TaxConfig } from '@shared/pricing'
import type { SalesStoreProfile, SalesTaxConfig } from '@shared/types'
import { Badge } from '../../components/ui/Badge'
import type { CompletedSale } from '../../stores/cart.store'

export interface ReceiptPreviewProps {
  store: SalesStoreProfile | null
  tax: SalesTaxConfig
  cashierName: string
  lines: readonly CartLine[]
  discount: DiscountConfig
  lastSale: CompletedSale | null
  now: Date
  paymentMethod: PaymentMethod
  amountTenderedCentavos: number | null
  reference: string | null
  changeCentavos: number | null
}

function storeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '₱'
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function formatTimestamp(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value)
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
      className={
        emphasis
          ? 'flex items-baseline justify-between border-t border-dashed border-line pt-2 text-base font-bold text-ink-900'
          : 'flex items-baseline justify-between text-xs text-ink-600'
      }
    >
      <span className={emphasis ? 'text-sm font-semibold' : undefined}>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}

function ReceiptLineRow({
  name,
  quantity,
  unitPriceCentavos,
}: {
  name: string
  quantity: number
  unitPriceCentavos: number
}) {
  return (
    <li className="flex items-start gap-2 py-1">
      <span className="w-5 shrink-0 text-right text-xs font-semibold tabular-nums text-brand-700">
        {quantity}×
      </span>
      <span className="min-w-0 flex-1 break-words text-xs text-ink-900">{name}</span>
      <span className="shrink-0 text-xs font-medium tabular-nums text-ink-900">
        {formatCentavos(unitPriceCentavos * quantity)}
      </span>
    </li>
  )
}

/** RIGHT column: live draft / final receipt (feature 03 §4.7). */
export function ReceiptPreview({
  store,
  tax,
  cashierName,
  lines,
  discount,
  lastSale,
  now,
  paymentMethod,
  amountTenderedCentavos,
  reference,
  changeCentavos,
}: ReceiptPreviewProps) {
  const isFinal = lastSale !== null
  const final = lastSale
  const effectiveTax: TaxConfig = final ? final.tax : tax
  const effectiveDiscount = final ? final.discount : discount
  const effectiveLines = final ? final.lines : lines
  const draftTotals = computeCartTotals(lines, discount, tax)
  const totals = final
    ? {
        subtotalCentavos: final.result.subtotalCentavos,
        discountCentavos: final.result.discountCentavos,
        taxCentavos: final.result.taxCentavos,
        totalCentavos: final.result.totalCentavos,
      }
    : draftTotals
  const effectivePayment = final ? final.paymentMethod : paymentMethod
  const effectiveTendered = final ? final.amountTenderedCentavos : amountTenderedCentavos
  const effectiveReference = final ? final.reference : reference
  const effectiveChange = final ? final.result.changeCentavos : changeCentavos
  const appliedDiscount = final
    ? final.result.discountCentavos
    : discountCentavos(totals.subtotalCentavos, effectiveDiscount)

  return (
    <section
      aria-label="Receipt preview"
      className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-card"
    >
      <header className="shrink-0 border-b border-line px-3 py-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink-900">Receipt</h3>
          <Badge tone={isFinal ? 'success' : 'neutral'}>{isFinal ? 'PAID' : 'DRAFT'}</Badge>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-700 text-sm font-bold text-white">
            {store ? storeInitials(store.name) : '₱'}
          </div>
          <p className="mt-1.5 text-sm font-bold uppercase tracking-wide text-ink-900">
            {store?.name ?? 'Loading store…'}
          </p>
          {store?.address ? <p className="text-[11px] text-ink-600">{store.address}</p> : null}
          {store?.contact ? <p className="text-[11px] text-ink-600">{store.contact}</p> : null}
          {store?.tin ? <p className="text-[11px] text-ink-600">TIN {store.tin}</p> : null}
        </div>

        <div className="mt-3 border-y border-dashed border-line py-2 text-[11px] text-ink-600">
          <div className="flex justify-between gap-2">
            <span>Receipt</span>
            <span className="font-mono font-semibold text-ink-900">
              {final ? final.result.receiptNo : 'Pending'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Date</span>
            <span className="text-right text-ink-900">
              {formatTimestamp(final ? final.createdAt : now)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Cashier</span>
            <span className="truncate text-ink-900">{final ? final.cashierName : cashierName}</span>
          </div>
        </div>

        {effectiveLines.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-400">No items yet.</p>
        ) : (
          <ul className="py-2" aria-label="Receipt lines">
            {effectiveLines.map((line) => (
              <ReceiptLineRow
                key={line.productId}
                name={line.name}
                quantity={line.quantity}
                unitPriceCentavos={line.unitPriceCentavos}
              />
            ))}
          </ul>
        )}

        <div className="space-y-1 border-t border-dashed border-line pt-2">
          <AmountRow label="Subtotal" value={formatCentavos(totals.subtotalCentavos)} />
          <AmountRow
            label={
              appliedDiscount > 0 ? discountLabel(effectiveDiscount) : 'Discount'
            }
            value={
              appliedDiscount > 0
                ? `−${formatCentavos(appliedDiscount)}`
                : formatCentavos(0)
            }
          />
          <AmountRow label={taxLabel(effectiveTax)} value={formatCentavos(totals.taxCentavos)} />
          <AmountRow label="Total" value={formatCentavos(totals.totalCentavos)} emphasis />
        </div>

        <div className="mt-2 space-y-1 border-t border-dashed border-line pt-2 text-[11px] text-ink-600">
          <div className="flex justify-between gap-2">
            <span>Payment</span>
            <span className="font-medium text-ink-900">
              {PAYMENT_METHOD_LABELS[effectivePayment]}
            </span>
          </div>
          {effectivePayment === 'CASH' ? (
            <>
              <div className="flex justify-between gap-2">
                <span>Tendered</span>
                <span className="tabular-nums text-ink-900">
                  {effectiveTendered === null ? '—' : formatCentavos(effectiveTendered)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Change</span>
                <span className="tabular-nums font-semibold text-ink-900">
                  {effectiveChange === null ? '—' : formatCentavos(effectiveChange)}
                </span>
              </div>
            </>
          ) : effectiveReference ? (
            <div className="flex justify-between gap-2">
              <span>Reference</span>
              <span className="break-all text-right font-mono text-ink-900">
                {effectiveReference}
              </span>
            </div>
          ) : null}
        </div>

        {store?.receiptFooter ? (
          <p className="mt-3 text-center text-[11px] italic text-ink-600">
            {store.receiptFooter}
          </p>
        ) : null}
      </div>
    </section>
  )
}
