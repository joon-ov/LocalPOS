import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatCentavos } from '@shared/money'
import { PAYMENT_METHOD_LABELS } from '@shared/constants'
import type { DashboardDTO, DashboardLowStockItem, StockRow } from '@shared/types'
import { api, ApiError } from '../lib/api'
import { useSessionStore } from '../stores/session.store'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Spinner } from '../components/ui/Spinner'
import { AdjustStockModal } from './inventory/AdjustStockModal'
import type { AdjustStockResult } from '@shared/types'

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', hour12: true })
}

function formatUpdated(date: Date): string {
  return `Updated ${date.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })}`
}

function toStockRow(item: DashboardLowStockItem): StockRow {
  return {
    productId: item.id,
    name: item.name,
    sku: item.sku,
    categoryId: '',
    categoryName: '',
    stockQty: item.stockQty,
    lowStockThreshold: item.threshold,
    stockState: item.stockQty <= 0 ? 'OUT' : 'LOW',
    costCentavos: 0,
    stockValueCentavos: 0,
    lastMovementAt: null,
  }
}

export function DashboardScreen() {
  const session = useSessionStore((s) => s.session)
  const navigate = useNavigate()
  const isManager = session?.permissions.includes('reports.view') ?? false

  const [data, setData] = useState<DashboardDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [restockRow, setRestockRow] = useState<StockRow | null>(null)
  const lastRefreshRef = useRef(0)

  const load = useCallback(async (manual = false) => {
    const now = Date.now()
    if (manual && now - lastRefreshRef.current < 5000) return
    lastRefreshRef.current = now
    if (manual) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const result = await api.salesDashboard()
      setData(result)
      setUpdatedAt(new Date())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the dashboard.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void load(false)
  }, [load])

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      void load(false)
    }
    const id = window.setInterval(tick, 60_000)
    const onVis = () => {
      if (document.visibilityState === 'visible') void load(false)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [load])

  const onRestockSaved = useCallback((_result: AdjustStockResult) => {
    void _result
    setRestockRow(null)
    void load(true)
  }, [load])

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center gap-3 py-20 text-sm text-ink-600">
        <Spinner className="h-5 w-5" />
        <span>Loading dashboard…</span>
      </div>
    )
  }

  if (error && !data) {
    return (
      <Card className="space-y-3 p-6 text-center">
        <p className="text-sm text-danger">{error}</p>
        <Button variant="secondary" onClick={() => void load(true)}>Retry</Button>
      </Card>
    )
  }

  const kpis = data?.kpis

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-brand-900">Welcome, {session?.user.fullName ?? 'User'}</h2>
          <p className="text-sm text-ink-600">
            {data?.scope === 'SELF' ? 'Your sales for today.' : "Today's store performance at a glance."}
          </p>
          {updatedAt ? <p className="mt-1 text-xs text-ink-500">{formatUpdated(updatedAt)}</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void load(true)} loading={refreshing}>Refresh</Button>
          <Button onClick={() => navigate('/sales')}>New Sale</Button>
          {isManager ? <Button variant="secondary" onClick={() => navigate('/products')}>Add Product</Button> : null}
          {isManager ? <Button variant="secondary" onClick={() => navigate('/reports')}>View Reports</Button> : null}
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-danger/20 bg-danger/5 px-4 py-3 text-sm text-danger">
          {error} <button className="font-semibold underline" onClick={() => void load(true)}>Retry</button>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Gross Sales" value={formatCentavos(kpis?.grossSalesCentavos ?? 0)} />
        <KpiCard label="Transactions" value={String(kpis?.transactions ?? 0)} />
        <KpiCard label="Average Sale" value={formatCentavos(kpis?.averageSaleCentavos ?? 0)} />
        <KpiCard label="Items Sold" value={String(kpis?.itemsSold ?? 0)} />
      </div>

      <div className={isManager ? 'grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]' : 'grid gap-4'}>
        <Card className="overflow-hidden">
          <div className="border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold text-ink-900">Recent sales</h2>
          </div>
          {data && data.recent.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-ink-600">No sales today yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-surface-2 text-xs uppercase tracking-wide text-ink-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Receipt</th>
                    <th className="px-4 py-3 font-semibold">Time</th>
                    <th className="px-4 py-3 font-semibold">Cashier</th>
                    <th className="px-4 py-3 font-semibold">Items</th>
                    <th className="px-4 py-3 font-semibold">Total</th>
                    <th className="px-4 py-3 font-semibold">Payment</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(data?.recent ?? []).map((row) => (
                    <tr key={row.id} className="hover:bg-brand-50/40">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-ink-900">{row.receiptNo}</td>
                      <td className="px-4 py-3 text-ink-700">{formatTime(row.createdAt)}</td>
                      <td className="px-4 py-3 text-ink-700">{row.cashierName}</td>
                      <td className="px-4 py-3 text-ink-700">{row.itemCount}</td>
                      <td className="px-4 py-3 font-medium text-ink-900">{formatCentavos(row.totalCentavos)}</td>
                      <td className="px-4 py-3 text-ink-700">{PAYMENT_METHOD_LABELS[row.paymentMethod]}</td>
                      <td className="px-4 py-3">
                        <Badge tone={row.status === 'VOIDED' ? 'danger' : 'success'}>
                          {row.status === 'VOIDED' ? 'VOIDED' : 'PAID'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {isManager ? (
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold text-ink-900">Stock alerts</h2>
              <div className="flex gap-2 text-xs">
                <span className="rounded-full bg-warning/10 px-2 py-1 font-medium text-warning">
                  Low: {data?.counts?.lowStock ?? 0}
                </span>
                <span className="rounded-full bg-danger/10 px-2 py-1 font-medium text-danger">
                  Out: {data?.counts?.outOfStock ?? 0}
                </span>
              </div>
            </div>
            {!data?.lowStock || data.lowStock.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-ink-600">No low-stock products right now.</div>
            ) : (
              <ul className="divide-y divide-line">
                {data.lowStock.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink-900">{item.name}</p>
                      <p className="text-xs text-ink-500">
                        {item.sku} · {item.stockQty} on hand / threshold {item.threshold}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={item.stockQty <= 0 ? 'danger' : 'warning'}>
                        {item.stockQty <= 0 ? 'Out of stock' : 'Low stock'}
                      </Badge>
                      <Button variant="secondary" size="sm" onClick={() => setRestockRow(toStockRow(item))}>
                        Restock
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}
      </div>

      <AdjustStockModal
        open={restockRow !== null}
        row={restockRow}
        onClose={() => setRestockRow(null)}
        onSaved={onRestockSaved}
      />
    </div>
  )
}

function KpiCard({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-ink-900">{value}</p>
    </Card>
  )
}
