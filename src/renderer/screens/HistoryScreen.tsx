import { useCallback, useEffect, useMemo, useState } from 'react'
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from '@shared/constants'
import type { PaymentMethod } from '@shared/constants'
import { formatCentavos } from '@shared/money'
import type { CashierOption, SaleDetail, SaleListResult, SaleSummary } from '@shared/types'
import type { ReceiptFormat } from '@shared/receipt'
import { ApiError, api } from '../lib/api'
import { cn } from '../lib/cn'
import { useSessionStore } from '../stores/session.store'
import { toast, useToastStore } from '../stores/toast.store'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Modal } from '../components/ui/Modal'
import { Select } from '../components/ui/Select'
import { Spinner } from '../components/ui/Spinner'
import { TextField } from '../components/ui/TextField'
import { ReceiptDocument } from '../components/receipt/ReceiptDocument'

type StatusFilter = 'ALL' | 'COMPLETED' | 'VOIDED'

interface Filters {
  from: string
  to: string
  cashierId: string
  method: '' | PaymentMethod
  status: StatusFilter
  receiptQuery: string
}

function todayYmd(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function defaultFilters(): Filters {
  const today = todayYmd()
  return {
    from: today,
    to: today,
    cashierId: '',
    method: '',
    status: 'ALL',
    receiptQuery: '',
  }
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

function statusTone(status: SaleSummary['status']): 'success' | 'danger' {
  return status === 'VOIDED' ? 'danger' : 'success'
}

function statusLabel(status: SaleSummary['status']): string {
  return status === 'VOIDED' ? 'VOIDED' : 'PAID'
}

function isDefaultFilters(filters: Filters): boolean {
  const d = defaultFilters()
  return (
    filters.from === d.from &&
    filters.to === d.to &&
    filters.cashierId === d.cashierId &&
    filters.method === d.method &&
    filters.status === d.status &&
    filters.receiptQuery === d.receiptQuery
  )
}

export function HistoryScreen() {
  const session = useSessionStore((s) => s.session)
  const canViewAll = session?.permissions.includes('history.viewAll') ?? false
  const canVoid = session?.permissions.includes('sales.void') ?? false
  const canExport = canViewAll

  const [filters, setFilters] = useState<Filters>(defaultFilters)
  const [applied, setApplied] = useState<Filters>(defaultFilters)
  const [page, setPage] = useState(1)
  const [data, setData] = useState<SaleListResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [cashiers, setCashiers] = useState<CashierOption[]>([])

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<SaleDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const [exporting, setExporting] = useState(false)
  const [receiptExporting, setReceiptExporting] = useState<ReceiptFormat | null>(null)

  const [voidOpen, setVoidOpen] = useState(false)
  const [voidReason, setVoidReason] = useState('')
  const [voidConfirm, setVoidConfirm] = useState('')
  const [voiding, setVoiding] = useState(false)
  const [voidError, setVoidError] = useState<string | null>(null)

  const load = useCallback(async (next: Filters, nextPage: number) => {
    setLoading(true)
    setLoadError(null)
    try {
      const result = await api.salesList({
        from: next.from || undefined,
        to: next.to || undefined,
        cashierId: canViewAll && next.cashierId ? next.cashierId : undefined,
        method: next.method || undefined,
        status: next.status,
        receiptQuery: next.receiptQuery || undefined,
        page: nextPage,
      })
      setData(result)
      setPage(result.page)
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Could not load sales history.'
      setLoadError(message)
    } finally {
      setLoading(false)
    }
  }, [canViewAll])

  useEffect(() => {
    void load(applied, 1)
  }, [applied, load])

  useEffect(() => {
    if (!canViewAll) return
    void api.salesCashiers().then(setCashiers).catch(() => {})
  }, [canViewAll])

  const openDetail = useCallback(async (saleId: string) => {
    setSelectedId(saleId)
    setDetail(null)
    setDetailLoading(true)
    try {
      const result = await api.salesGet({ saleId })
      setDetail(result)
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Could not load this sale.'
      toast.error(message)
      setSelectedId(null)
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const closeDetail = useCallback(() => {
    if (voiding) return
    setSelectedId(null)
    setDetail(null)
    setVoidOpen(false)
    setVoidReason('')
    setVoidConfirm('')
    setVoidError(null)
  }, [voiding])

  const applyFilters = useCallback(() => {
    setApplied({ ...filters, receiptQuery: filters.receiptQuery.trim() })
  }, [filters])

  const resetFilters = useCallback(() => {
    const next = defaultFilters()
    setFilters(next)
    setApplied(next)
  }, [])

  const exportCsv = useCallback(async () => {
    setExporting(true)
    try {
      const result = await api.salesExportCsv({
        from: applied.from || undefined,
        to: applied.to || undefined,
        cashierId: canViewAll && applied.cashierId ? applied.cashierId : undefined,
        method: applied.method || undefined,
        status: applied.status,
        receiptQuery: applied.receiptQuery || undefined,
        page: 1,
      })
      if (result.cancelled) return
      useToastStore.getState().push('success', `CSV exported: ${result.path}`, {
        action: {
          label: 'Show in folder',
          onAct: () => {
            void api.receiptShowInFolder({ path: result.path }).catch((error) => {
              toast.error(error instanceof ApiError ? error.message : 'Could not open the folder.')
            })
          },
        },
        durationMs: 8_000,
      })
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Could not export sales.')
    } finally {
      setExporting(false)
    }
  }, [applied, canViewAll])

  const exportReceipt = useCallback(async (format: ReceiptFormat) => {
    if (!detail) return
    setReceiptExporting(format)
    try {
      const result = await api.receiptExport({ saleId: detail.id, format })
      if (result.cancelled) return
      useToastStore.getState().push('success', `Saved ${result.path}`, {
        action: {
          label: 'Show in folder',
          onAct: () => {
            void api.receiptShowInFolder({ path: result.path }).catch((error) => {
              toast.error(error instanceof ApiError ? error.message : 'Could not open the folder.')
            })
          },
        },
        durationMs: 8_000,
      })
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : 'Could not save the receipt.')
    } finally {
      setReceiptExporting(null)
    }
  }, [detail])

  const submitVoid = useCallback(async () => {
    if (!detail) return
    setVoiding(true)
    setVoidError(null)
    try {
      const updated = await api.salesVoid({
        saleId: detail.id,
        reason: voidReason,
        confirmWord: voidConfirm,
      })
      setDetail(updated)
      setVoidOpen(false)
      setVoidReason('')
      setVoidConfirm('')
      toast.success('Sale voided. Stock restored.')
      void load(applied, page)
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Could not void this sale.'
      setVoidError(message)
      if (error instanceof ApiError && error.code === 'SALE_ALREADY_VOIDED') {
        void openDetail(detail.id)
        void load(applied, page)
      }
    } finally {
      setVoiding(false)
    }
  }, [detail, voidReason, voidConfirm, load, applied, page, openDetail])

  const rows = data?.rows ?? []
  const totalPages = data?.totalPages ?? 1

  const summaryLine = useMemo(() => {
    if (!data) return null
    const start = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1
    const end = Math.min(data.page * data.pageSize, data.total)
    return `Showing ${start}-${end} of ${data.total}`
  }, [data])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-ink-600">
            Review completed sales, open a receipt, and void a sale when needed.
          </p>
        </div>
        {canExport ? (
          <Button variant="secondary" onClick={() => void exportCsv()} loading={exporting} disabled={loading}>
            Export CSV
          </Button>
        ) : null}
      </div>

      <Card className="space-y-4 p-4">
        <div className={cn('grid gap-3', canViewAll ? 'md:grid-cols-2 xl:grid-cols-6' : 'md:grid-cols-2 xl:grid-cols-5')}>
          <TextField
            label="From"
            type="date"
            value={filters.from}
            onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
            disabled={!canViewAll}
          />
          <TextField
            label="To"
            type="date"
            value={filters.to}
            onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
            disabled={!canViewAll}
          />
          {canViewAll ? (
            <Select
              label="Cashier"
              value={filters.cashierId}
              onChange={(e) => setFilters((f) => ({ ...f, cashierId: e.target.value }))}
            >
              <option value="">All cashiers</option>
              {cashiers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          ) : null}
          <Select
            label="Payment method"
            value={filters.method}
            onChange={(e) => setFilters((f) => ({ ...f, method: e.target.value as Filters['method'] }))}
          >
            <option value="">All methods</option>
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>{PAYMENT_METHOD_LABELS[method]}</option>
            ))}
          </Select>
          <Select
            label="Status"
            value={filters.status}
            onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as StatusFilter }))}
          >
            <option value="ALL">All statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="VOIDED">Voided</option>
          </Select>
          <TextField
            label="Receipt no."
            placeholder="INV-..."
            value={filters.receiptQuery}
            onChange={(e) => setFilters((f) => ({ ...f, receiptQuery: e.target.value }))}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={applyFilters}>Apply filters</Button>
          <Button variant="ghost" onClick={resetFilters} disabled={isDefaultFilters(filters) && isDefaultFilters(applied)}>
            Reset filters
          </Button>
          {!canViewAll ? (
            <span className="text-xs text-ink-500">Showing your sales for today.</span>
          ) : null}
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-3 px-6 py-16 text-sm text-ink-600">
            <Spinner className="h-5 w-5" />
            <span>Loading sales…</span>
          </div>
        ) : loadError ? (
          <div className="space-y-3 px-6 py-12 text-center">
            <p className="text-sm text-danger">{loadError}</p>
            <Button variant="secondary" onClick={() => void load(applied, page)}>Try again</Button>
          </div>
        ) : rows.length === 0 ? (
          <div className="space-y-3 px-6 py-14 text-center">
            <p className="text-base font-medium text-ink-900">No sales found for these filters.</p>
            <p className="text-sm text-ink-600">Try a different date range or clear the filters.</p>
            <Button variant="secondary" onClick={resetFilters}>Reset filters</Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-surface-2 text-xs uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Receipt</th>
                  <th className="px-4 py-3 font-semibold">Date / time</th>
                  <th className="px-4 py-3 font-semibold">Cashier</th>
                  <th className="px-4 py-3 font-semibold">Items</th>
                  <th className="px-4 py-3 font-semibold">Total</th>
                  <th className="px-4 py-3 font-semibold">Payment</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="cursor-pointer hover:bg-brand-50/40"
                    onClick={() => void openDetail(row.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void openDetail(row.id) } }}
                    tabIndex={0}
                    data-testid={`sale-row-${row.receiptNo}`}
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-ink-900">{row.receiptNo}</td>
                    <td className="px-4 py-3 text-ink-700">{formatDateTime(row.createdAt)}</td>
                    <td className="px-4 py-3 text-ink-700">{row.cashierName}</td>
                    <td className="px-4 py-3 text-ink-700">{row.itemCount}</td>
                    <td className="px-4 py-3 font-medium text-ink-900">{formatCentavos(row.totalCentavos)}</td>
                    <td className="px-4 py-3 text-ink-700">{PAYMENT_METHOD_LABELS[row.paymentMethod]}</td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-ink-600">
            <span>{summaryLine}</span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => void load(applied, page - 1)}
              >
                Previous
              </Button>
              <span className="min-w-20 text-center text-xs text-ink-500">
                Page {data.page} of {totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages || loading}
                onClick={() => void load(applied, page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      <Modal
        open={selectedId !== null}
        title={detail?.receiptNo ?? 'Sale detail'}
        description={detail ? `${formatDateTime(detail.createdAt)} · ${detail.cashierName}` : undefined}
        onClose={closeDetail}
        widthClassName="max-w-5xl"
        dismissable={!voiding}
        footer={
          detail ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => void exportReceipt('pdf')} loading={receiptExporting === 'pdf'} disabled={receiptExporting !== null}>
                  Save PDF
                </Button>
                <Button variant="secondary" onClick={() => void exportReceipt('png')} loading={receiptExporting === 'png'} disabled={receiptExporting !== null}>
                  Save PNG
                </Button>
              </div>
              <div className="flex gap-2">
                {canVoid && detail.status === 'COMPLETED' ? (
                  <Button variant="danger" onClick={() => { setVoidError(null); setVoidOpen(true) }}>
                    Void sale
                  </Button>
                ) : null}
                <Button variant="ghost" onClick={closeDetail} disabled={voiding}>Close</Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {detailLoading || !detail ? (
          <div className="flex items-center justify-center gap-3 py-16 text-sm text-ink-600">
            <Spinner className="h-5 w-5" />
            <span>Loading receipt…</span>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="space-y-3">
              <div className="rounded-lg border border-line bg-surface-2 p-4">
                <h3 className="text-sm font-semibold text-ink-900">Sale details</h3>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  <div><dt className="text-ink-500">Receipt</dt><dd className="font-mono text-ink-900">{detail.receiptNo}</dd></div>
                  <div><dt className="text-ink-500">Status</dt><dd><Badge tone={statusTone(detail.status)}>{statusLabel(detail.status)}</Badge></dd></div>
                  <div><dt className="text-ink-500">Date</dt><dd className="text-ink-900">{formatDateTime(detail.createdAt)}</dd></div>
                  <div><dt className="text-ink-500">Cashier</dt><dd className="text-ink-900">{detail.cashierName}</dd></div>
                  <div><dt className="text-ink-500">Payment</dt><dd className="text-ink-900">{PAYMENT_METHOD_LABELS[detail.paymentMethod]}</dd></div>
                  <div><dt className="text-ink-500">Items</dt><dd className="text-ink-900">{detail.itemCount}</dd></div>
                  <div><dt className="text-ink-500">Subtotal</dt><dd className="text-ink-900">{formatCentavos(detail.subtotalCentavos)}</dd></div>
                  <div><dt className="text-ink-500">Discount</dt><dd className="text-ink-900">{formatCentavos(detail.discountCentavos)}</dd></div>
                  <div><dt className="text-ink-500">Tax</dt><dd className="text-ink-900">{formatCentavos(detail.taxCentavos)}</dd></div>
                  <div><dt className="text-ink-500">Total</dt><dd className="font-semibold text-ink-900">{formatCentavos(detail.totalCentavos)}</dd></div>
                  {detail.amountTenderedCentavos !== null ? (
                    <div><dt className="text-ink-500">Cash tendered</dt><dd className="text-ink-900">{formatCentavos(detail.amountTenderedCentavos)}</dd></div>
                  ) : null}
                  {detail.changeCentavos !== null ? (
                    <div><dt className="text-ink-500">Change</dt><dd className="text-ink-900">{formatCentavos(detail.changeCentavos)}</dd></div>
                  ) : null}
                  {detail.paymentReference ? (
                    <div className="col-span-2"><dt className="text-ink-500">Reference</dt><dd className="text-ink-900 break-all">{detail.paymentReference}</dd></div>
                  ) : null}
                </dl>
              </div>

              {detail.void ? (
                <div className="rounded-lg border border-danger/20 bg-danger/5 p-4">
                  <h3 className="text-sm font-semibold text-danger">Voided</h3>
                  <dl className="mt-2 space-y-1 text-sm">
                    <div><dt className="inline text-ink-500">Reason: </dt><dd className="inline text-ink-900">{detail.void.reason}</dd></div>
                    <div><dt className="inline text-ink-500">Voided by: </dt><dd className="inline text-ink-900">{detail.void.byName}</dd></div>
                    <div><dt className="inline text-ink-500">Voided at: </dt><dd className="inline text-ink-900">{formatDateTime(detail.void.at)}</dd></div>
                  </dl>
                </div>
              ) : null}

              <div className="rounded-lg border border-line">
                <div className="border-b border-line px-4 py-3">
                  <h3 className="text-sm font-semibold text-ink-900">Items</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-sm">
                    <thead className="bg-surface-2 text-xs uppercase tracking-wide text-ink-500">
                      <tr>
                        <th className="px-4 py-2 font-semibold">Item</th>
                        <th className="px-4 py-2 font-semibold">SKU</th>
                        <th className="px-4 py-2 font-semibold">Qty</th>
                        <th className="px-4 py-2 font-semibold">Price</th>
                        <th className="px-4 py-2 font-semibold">Line total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {detail.items.map((item) => (
                        <tr key={`${item.productId}-${item.position}`}>
                          <td className="px-4 py-2 text-ink-900">{item.name}</td>
                          <td className="px-4 py-2 font-mono text-xs text-ink-600">{item.sku}</td>
                          <td className="px-4 py-2 text-ink-700">{item.quantity}</td>
                          <td className="px-4 py-2 text-ink-700">{formatCentavos(item.unitPriceCentavos)}</td>
                          <td className="px-4 py-2 text-ink-900">{formatCentavos(item.lineTotalCentavos)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="min-h-0">
              <div className="overflow-hidden rounded-lg border border-line bg-surface shadow-card">
                <ReceiptDocument dto={detail.receipt} />
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={voidOpen && !!detail}
        title="Void sale"
        description="This restores tracked items to stock and marks the sale as VOIDED. It cannot be undone."
        onClose={() => { if (!voiding) { setVoidOpen(false); setVoidError(null) } }}
        widthClassName="max-w-lg"
        dismissable={!voiding}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => { setVoidOpen(false); setVoidError(null) }} disabled={voiding}>Cancel</Button>
            <Button variant="danger" onClick={() => void submitVoid()} loading={voiding}>
              Void sale
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-ink-700">
            Voiding <span className="font-mono font-semibold">{detail?.receiptNo}</span> will keep the
            original record but remove it from revenue totals.
          </p>
          <TextField
            label="Reason"
            value={voidReason}
            onChange={(e) => setVoidReason(e.target.value)}
            placeholder="Why is this sale being voided?"
            error={voidError && voidReason.trim().length < 5 ? voidError : undefined}
            helper="5 to 200 characters."
          />
          <TextField
            label="Type VOID to confirm"
            value={voidConfirm}
            onChange={(e) => setVoidConfirm(e.target.value)}
            placeholder="VOID"
            error={voidError && voidReason.trim().length >= 5 ? voidError : undefined}
          />
          {voidError && voidReason.trim().length >= 5 && voidConfirm.toUpperCase() === 'VOID' ? (
            <p className="text-sm text-danger">{voidError}</p>
          ) : null}
        </div>
      </Modal>
    </div>
  )
}
