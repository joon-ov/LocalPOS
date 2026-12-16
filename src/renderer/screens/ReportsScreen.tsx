import { useCallback, useEffect, useState } from 'react'
import { formatCentavos } from '@shared/money'
import type { DateRangePreset } from '@shared/date-range'
import { DATE_RANGE_PRESETS } from '@shared/date-range'
import type {
  CashierReport,
  CategoryReport,
  InventoryReport,
  PaymentReport,
  ProductReport,
  SummaryReport,
  TimeSeriesReport,
} from '@shared/types'
import type { ReportExportInput } from '@shared/schemas'
import { ApiError, api } from '../lib/api'
import { useToastStore, toast } from '../stores/toast.store'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Select } from '../components/ui/Select'
import { Spinner } from '../components/ui/Spinner'
import { TextField } from '../components/ui/TextField'

const PRESET_LABELS: Record<DateRangePreset, string> = {
  TODAY: 'Today',
  YESTERDAY: 'Yesterday',
  LAST_7: 'Last 7 days',
  THIS_MONTH: 'This month',
  CUSTOM: 'Custom',
}

interface RangeState {
  preset: DateRangePreset
  from: string
  to: string
}

function defaultRange(): RangeState {
  return { preset: 'TODAY', from: '', to: '' }
}

function pct(bp: number): string {
  return `${(bp / 100).toFixed(1)}%`
}

export function ReportsScreen() {
  const [range, setRange] = useState<RangeState>(defaultRange)
  const [applied, setApplied] = useState<RangeState>(defaultRange)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [summary, setSummary] = useState<SummaryReport | null>(null)
  const [payments, setPayments] = useState<PaymentReport | null>(null)
  const [products, setProducts] = useState<ProductReport | null>(null)
  const [categories, setCategories] = useState<CategoryReport | null>(null)
  const [timeseries, setTimeseries] = useState<TimeSeriesReport | null>(null)
  const [cashiers, setCashiers] = useState<CashierReport | null>(null)
  const [inventory, setInventory] = useState<InventoryReport | null>(null)

  const rangeInput = useCallback((r: RangeState) => {
    return {
      preset: r.preset,
      ...(r.preset === 'CUSTOM' ? { from: r.from, to: r.to } : {}),
    }
  }, [])

  const load = useCallback(async (r: RangeState) => {
    setLoading(true)
    setError(null)
    const input = rangeInput(r)
    try {
      const [s, p, pr, c, t, ca, inv] = await Promise.all([
        api.reportsSummary(input),
        api.reportsPayments(input),
        api.reportsTopProducts({ ...input, limit: 10 }),
        api.reportsCategories(input),
        api.reportsTimeseries(input),
        api.reportsCashiers(input),
        api.reportsInventory(),
      ])
      setSummary(s)
      setPayments(p)
      setProducts(pr)
      setCategories(c)
      setTimeseries(t)
      setCashiers(ca)
      setInventory(inv)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load reports.')
    } finally {
      setLoading(false)
    }
  }, [rangeInput])

  useEffect(() => {
    void load(applied)
  }, [applied, load])

  const apply = () => setApplied({ ...range })
  const meta = summary?.range

  const exportBlock = useCallback(async (block: ReportExportInput['block']) => {
    try {
      const result = await api.reportsExport({
        ...rangeInput(applied),
        block,
        topLimit: 10,
      } as ReportExportInput)
      if (result.cancelled) return
      useToastStore.getState().push('success', `CSV exported: ${result.path}`, {
        action: {
          label: 'Show in folder',
          onAct: () => {
            void api.receiptShowInFolder({ path: result.path }).catch((err) => {
              toast.error(err instanceof ApiError ? err.message : 'Could not open the folder.')
            })
          },
        },
        durationMs: 8_000,
      })
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export the report.')
    }
  }, [applied, rangeInput])

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-ink-600">Sales and inventory reports for the selected period.</p>
          {meta ? <p className="mt-1 text-xs text-ink-500">{meta.label}</p> : null}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-44">
            <Select
              label="Range"
              value={range.preset}
              onChange={(e) => setRange((r) => ({ ...r, preset: e.target.value as DateRangePreset }))}
            >
              {DATE_RANGE_PRESETS.map((p) => (
                <option key={p} value={p}>{PRESET_LABELS[p]}</option>
              ))}
            </Select>
          </div>
          {range.preset === 'CUSTOM' ? (
            <>
              <TextField label="From" type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
              <TextField label="To" type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
            </>
          ) : null}
          <Button onClick={apply}>Apply</Button>
          <Button variant="secondary" onClick={() => void load(applied)} loading={loading}>Refresh</Button>
        </div>
      </div>

      {error ? (
        <Card className="space-y-3 p-6 text-center">
          <p className="text-sm text-danger">{error}</p>
          <Button variant="secondary" onClick={() => void load(applied)}>Retry</Button>
        </Card>
      ) : null}

      {loading && !summary ? (
        <div className="flex items-center justify-center gap-3 py-20 text-sm text-ink-600">
          <Spinner className="h-5 w-5" />
          <span>Loading reports…</span>
        </div>
      ) : null}

      {summary ? (
        <>
          <section className="space-y-3">
            <SectionHeader title="Summary" onExport={() => void exportBlock('summary')} />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi label="Gross sales" value={formatCentavos(summary.grossCentavos)} />
              <Kpi label="Sales excl. tax" value={formatCentavos(summary.netCentavos)} />
              <Kpi label="Transactions" value={String(summary.transactions)} />
              <Kpi label="Average sale" value={formatCentavos(summary.averageCentavos)} />
              <Kpi label="Items sold" value={String(summary.itemsSold)} />
              <Kpi label="Discounts given" value={formatCentavos(summary.discountCentavos)} />
              <Kpi label="Tax collected" value={formatCentavos(summary.taxCentavos)} />
              <Kpi label="Voids" value={`${summary.voidCount} (${formatCentavos(summary.voidValueCentavos)})`} />
            </div>
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="overflow-hidden">
              <SectionHeader title="Payment methods" onExport={() => void exportBlock('payments')} inside />
              {payments && payments.rows.some((r) => r.count > 0) ? (
                <div className="grid gap-4 p-4 md:grid-cols-[180px_minmax(0,1fr)]">
                  <Donut rows={payments.rows} />
                  <SimpleTable
                    columns={['Method', 'Transactions', 'Total', 'Share']}
                    rows={payments.rows.map((r) => [r.label, String(r.count), formatCentavos(r.totalCentavos), pct(r.shareBp)])}
                  />
                </div>
              ) : (
                <EmptyBlock message="No sales in this period." />
              )}
            </Card>

            <Card className="overflow-hidden">
              <SectionHeader title="Top products" onExport={() => void exportBlock('products')} inside />
              {products && products.rows.length > 0 ? (
                <div className="p-4">
                  <SimpleTable
                    columns={['Product', 'Qty', 'Revenue', 'Share']}
                    rows={products.rows.map((r) => [r.name, String(r.quantity), formatCentavos(r.revenueCentavos), pct(r.shareBp)])}
                  />
                </div>
              ) : (
                <EmptyBlock message="No sales in this period." />
              )}
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="overflow-hidden">
              <SectionHeader title="Sales by category" onExport={() => void exportBlock('categories')} inside />
              {categories && categories.rows.length > 0 ? (
                <div className="space-y-3 p-4">
                  {categories.rows.map((row) => (
                    <BarRow key={row.categoryId + row.name} label={row.name} valueLabel={formatCentavos(row.revenueCentavos)} bp={row.shareBp} />
                  ))}
                </div>
              ) : (
                <EmptyBlock message="No sales in this period." />
              )}
            </Card>

            <Card className="overflow-hidden">
              <SectionHeader title="Sales over time" onExport={() => void exportBlock('timeseries')} inside />
              {timeseries && timeseries.rows.some((r) => r.totalCentavos > 0 || r.transactions > 0) ? (
                <div className="space-y-2 p-4">
                  {timeseries.rows.map((row) => {
                    const max = Math.max(...timeseries.rows.map((r) => r.totalCentavos), 1)
                    const bp = Math.round((row.totalCentavos * 10_000) / max)
                    return <BarRow key={row.bucketStartIso} label={row.label} valueLabel={formatCentavos(row.totalCentavos)} bp={bp} />
                  })}
                </div>
              ) : (
                <EmptyBlock message="No sales in this period." />
              )}
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="overflow-hidden">
              <SectionHeader title="Cashier performance" onExport={() => void exportBlock('cashiers')} inside />
              {cashiers && cashiers.rows.length > 0 ? (
                <div className="p-4">
                  <SimpleTable
                    columns={['Cashier', 'Sales', 'Gross', 'Avg', 'Items', 'Voids']}
                    rows={cashiers.rows.map((r) => [r.name, String(r.count), formatCentavos(r.grossCentavos), formatCentavos(r.averageCentavos), String(r.itemsSold), String(r.voidCount)])}
                  />
                </div>
              ) : (
                <EmptyBlock message="No cashier data for this period." />
              )}
            </Card>

            <Card className="overflow-hidden">
              <div className="border-b border-line px-4 py-3">
                <h2 className="text-sm font-semibold text-ink-900">Inventory snapshot</h2>
                <p className="text-xs text-ink-500">Current state (not date-ranged)</p>
              </div>
              {inventory ? (
                <div className="grid gap-4 p-4 sm:grid-cols-2">
                  <Kpi label="Stock value (cost)" value={formatCentavos(inventory.stockValueCentavos)} />
                  <Kpi label="Units on hand" value={String(inventory.unitsOnHand)} />
                  <Kpi label="Low stock items" value={String(inventory.lowStock)} />
                  <Kpi label="Out of stock items" value={String(inventory.outOfStock)} />
                </div>
              ) : (
                <EmptyBlock message="Inventory snapshot unavailable." />
              )}
            </Card>
          </div>
        </>
      ) : null}
    </div>
  )
}

function SectionHeader({ title, onExport, inside }: { title: string; onExport?: () => void; inside?: boolean }) {
  return (
    <div className={inside ? 'flex items-center justify-between border-b border-line px-4 py-3' : 'flex items-center justify-between'}>
      <h2 className="text-sm font-semibold text-ink-900">{title}</h2>
      {onExport ? <Button variant="ghost" size="sm" onClick={onExport}>Export CSV</Button> : null}
    </div>
  )
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
      <p className="mt-2 text-xl font-semibold text-ink-900">{value}</p>
    </Card>
  )
}

function EmptyBlock({ message }: { message: string }) {
  return <div className="px-4 py-10 text-center text-sm text-ink-600">{message}</div>
}

function SimpleTable({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-surface-2 text-xs uppercase tracking-wide text-ink-500">
          <tr>{columns.map((c) => <th key={c} className="px-3 py-2 font-semibold">{c}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => <td key={j} className="px-3 py-2 text-ink-700">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function BarRow({ label, valueLabel, bp }: { label: string; valueLabel: string; bp: number }) {
  const width = Math.max(0, Math.min(100, bp / 100))
  return (
    <div className="grid grid-cols-[140px_minmax(0,1fr)_100px] items-center gap-3 text-sm">
      <span className="truncate text-ink-700" title={label}>{label}</span>
      <div className="h-2.5 rounded-full bg-surface-3">
        <div className="h-2.5 rounded-full bg-brand-600" style={{ width: `${width}%` }} />
      </div>
      <span className="text-right font-medium text-ink-900">{valueLabel}</span>
    </div>
  )
}

const DONUT_COLORS = ['#0F766E', '#2563EB', '#D97706', '#DC2626', '#7C3AED', '#64748B']

function Donut({ rows }: { rows: { label: string; totalCentavos: number; shareBp: number }[] }) {
  const total = rows.reduce((s, r) => s + r.totalCentavos, 0)
  const radius = 54
  const circumference = 2 * Math.PI * radius
  let offset = 0
  return (
    <div className="flex items-center justify-center">
      <svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label="Payment method breakdown">
        <circle cx="70" cy="70" r={radius} fill="none" stroke="#E5E7EB" strokeWidth="18" />
        {total > 0
          ? rows.map((row, i) => {
              const frac = row.totalCentavos / total
              const dash = frac * circumference
              const seg = (
                <circle
                  key={row.label}
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke={DONUT_COLORS[i % DONUT_COLORS.length]}
                  strokeWidth="18"
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 70 70)"
                />
              )
              offset += dash
              return seg
            })
          : null}
        <text x="70" y="74" textAnchor="middle" fontSize="12" fill="#475569">
          {total > 0 ? 'Sales' : 'No data'}
        </text>
      </svg>
    </div>
  )
}
