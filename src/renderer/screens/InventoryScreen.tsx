import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { INVENTORY_MOVEMENT_TYPES } from '@shared/constants'
import type { InventoryMovementType } from '@shared/constants'
import {
  MOVEMENT_PAGE_SIZE,
  MOVEMENT_TYPE_LABELS,
  signedDelta,
} from '@shared/inventory'
import { formatCentavos } from '@shared/money'
import type { StockState } from '@shared/products'
import type {
  Category,
  InventoryMovement,
  InventorySummary,
  Product,
  StockRow,
} from '@shared/types'
import { useSessionStore } from '../stores/session.store'
import { api, ApiError } from '../lib/api'
import { cn } from '../lib/cn'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Select } from '../components/ui/Select'
import { TextField } from '../components/ui/TextField'
import { Spinner } from '../components/ui/Spinner'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CheckIcon,
  EditIcon,
  InventoryIcon,
  SearchIcon,
} from '../components/ui/icons'
import { AdjustStockModal } from './inventory/AdjustStockModal'
import { ReconcileDialog } from './inventory/ReconcileDialog'

type Tab = 'levels' | 'movements'

const STOCK_BADGE: Record<StockState, { tone: 'success' | 'warning' | 'danger' | 'neutral'; label: string }> = {
  IN_STOCK: { tone: 'success', label: 'In stock' },
  LOW: { tone: 'warning', label: 'Low stock' },
  OUT: { tone: 'danger', label: 'Out of stock' },
  UNTRACKED: { tone: 'neutral', label: 'Not tracked' },
}

const MOVEMENT_TONE: Record<InventoryMovementType, 'success' | 'warning' | 'danger' | 'neutral' | 'info'> = {
  INITIAL: 'neutral',
  SALE: 'info',
  VOID_RETURN: 'warning',
  ADJUSTMENT_IN: 'success',
  ADJUSTMENT_OUT: 'danger',
  CORRECTION: 'neutral',
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function InventoryScreen() {
  const session = useSessionStore((state) => state.session)
  const canAdjust = session?.permissions.includes('inventory.adjust') ?? false
  const canReconcile = session?.user.role === 'ADMIN'

  const [tab, setTab] = useState<Tab>('levels')

  // Shared lookups
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])

  // Stock levels
  const [rows, setRows] = useState<StockRow[]>([])
  const [summary, setSummary] = useState<InventorySummary | null>(null)
  const [levelsLoading, setLevelsLoading] = useState(true)
  const [levelsError, setLevelsError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [lowOnly, setLowOnly] = useState(false)
  const [outOnly, setOutOnly] = useState(false)

  // Movement history
  const [movements, setMovements] = useState<InventoryMovement[]>([])
  const [movementTotal, setMovementTotal] = useState(0)
  const [movementLimit, setMovementLimit] = useState(MOVEMENT_PAGE_SIZE)
  const [movementOffset, setMovementOffset] = useState(0)
  const [movementsLoading, setMovementsLoading] = useState(false)
  const [movementsError, setMovementsError] = useState<string | null>(null)
  const [movementProduct, setMovementProduct] = useState('all')
  const [movementType, setMovementType] = useState('all')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')

  // Dialogs
  const [adjusting, setAdjusting] = useState<StockRow | null>(null)
  const [reconcileOpen, setReconcileOpen] = useState(false)

  const levelsRequest = useRef(0)
  const movementsRequest = useRef(0)

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), 250)
    return () => clearTimeout(id)
  }, [query])

  const loadLevels = useCallback(async () => {
    const current = levelsRequest.current + 1
    levelsRequest.current = current
    setLevelsLoading(true)
    setLevelsError(null)
    try {
      const result = await api.inventoryList({
        query: debouncedQuery || undefined,
        categoryId: categoryFilter === 'all' ? undefined : categoryFilter,
        lowStockOnly: lowOnly || undefined,
        outOfStockOnly: outOnly || undefined,
      })
      if (levelsRequest.current === current) {
        setRows(result.rows)
        setSummary(result.summary)
      }
    } catch (caught) {
      if (levelsRequest.current === current) {
        setLevelsError(
          caught instanceof ApiError ? caught.message : 'Stock levels could not be loaded.',
        )
      }
    } finally {
      if (levelsRequest.current === current) setLevelsLoading(false)
    }
  }, [debouncedQuery, categoryFilter, lowOnly, outOnly])

  const loadMovements = useCallback(async () => {
    const current = movementsRequest.current + 1
    movementsRequest.current = current
    setMovementsLoading(true)
    setMovementsError(null)
    try {
      const page = await api.inventoryMovements({
        productId: movementProduct === 'all' ? undefined : movementProduct,
        type: movementType === 'all' ? undefined : (movementType as InventoryMovementType),
        from: fromDate || undefined,
        to: toDate || undefined,
        limit: MOVEMENT_PAGE_SIZE,
        offset: movementOffset,
      })
      if (movementsRequest.current === current) {
        setMovements(page.rows)
        setMovementTotal(page.total)
        setMovementLimit(page.limit)
      }
    } catch (caught) {
      if (movementsRequest.current === current) {
        setMovementsError(
          caught instanceof ApiError ? caught.message : 'Movement history could not be loaded.',
        )
      }
    } finally {
      if (movementsRequest.current === current) setMovementsLoading(false)
    }
  }, [movementProduct, movementType, fromDate, toDate, movementOffset])

  useEffect(() => {
    void loadLevels()
  }, [loadLevels])

  useEffect(() => {
    if (tab === 'movements') void loadMovements()
  }, [tab, loadMovements])

  const loadLookups = useCallback(async () => {
    try {
      const [categoryRows, productRows] = await Promise.all([
        api.categoriesList({ includeArchived: true }),
        api.productsList({ includeArchived: true }),
      ])
      setCategories(categoryRows)
      setProducts(productRows)
    } catch {
      // Filters still work without the optional category/product lookups.
    }
  }, [])

  useEffect(() => {
    void loadLookups()
  }, [loadLookups])

  const activeCategories = useMemo(() => categories.filter((c) => c.isActive), [categories])
  const movementProducts = useMemo(() => products, [products])

  const totalPages = Math.max(1, Math.ceil(movementTotal / movementLimit))
  const currentPage = Math.floor(movementOffset / movementLimit) + 1
  const firstShown = movementTotal === 0 ? 0 : movementOffset + 1
  const lastShown = Math.min(movementOffset + movementLimit, movementTotal)

  function switchTab(next: Tab): void {
    setTab(next)
    if (next === 'movements') setMovementOffset(0)
  }

  function resetMovementPage(): void {
    setMovementOffset(0)
  }

  function toggleLow(): void {
    setLowOnly((value) => !value)
    if (!lowOnly) setOutOnly(false)
  }

  function toggleOut(): void {
    setOutOnly((value) => !value)
    if (!outOnly) setLowOnly(false)
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-brand-900">Inventory</h1>
          <p className="mt-1 text-sm text-ink-600">
            Every quantity change is recorded in the movement ledger; the on-hand balance can
            always be proven by its history.
          </p>
        </div>
        {canReconcile && (
          <Button
            variant="secondary"
            iconLeft={<CheckIcon className="h-4 w-4" />}
            onClick={() => setReconcileOpen(true)}
          >
            Reconcile ledger
          </Button>
        )}
      </div>

      {summary && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
              Stock value at cost
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-brand-900">
              {formatCentavos(summary.totalStockValueCentavos)}
            </p>
            <p className="mt-1 text-xs text-ink-600">All active tracked products.</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
              Low stock
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-warning">
              {summary.lowStockCount}
            </p>
            <p className="mt-1 text-xs text-ink-600">At or below the threshold, above zero.</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
              Out of stock
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-danger">
              {summary.outOfStockCount}
            </p>
            <p className="mt-1 text-xs text-ink-600">Zero on hand.</p>
          </Card>
        </div>
      )}

      <div className="flex gap-1 border-b border-line" role="tablist" aria-label="Inventory views">
        {(
          [
            { value: 'levels', label: 'Stock levels' },
            { value: 'movements', label: 'Movement history' },
          ] as const
        ).map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={tab === option.value}
            onClick={() => switchTab(option.value)}
            className={cn(
              '-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors',
              tab === option.value
                ? 'border-brand-700 text-brand-800'
                : 'border-transparent text-ink-600 hover:text-brand-700',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {tab === 'levels' ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
            <div className="relative min-w-[14rem] flex-1">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <input
                type="search"
                aria-label="Search stock"
                placeholder="Search by name or SKU"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className={cn(
                  'h-10 w-full rounded-md border border-line bg-surface pl-9 pr-3 text-sm text-ink-900',
                  'placeholder:text-ink-400 transition-colors focus:border-brand-600 focus:outline-none',
                  'focus:ring-[3px] focus:ring-brand-100',
                )}
              />
            </div>
            <div className="w-44">
              <Select
                label="Category"
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
              >
                <option value="all">All categories</option>
                {activeCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-center gap-2 pb-0.5">
              <button
                type="button"
                aria-pressed={lowOnly}
                onClick={toggleLow}
                className={cn(
                  'h-10 rounded-md border px-3 text-sm font-semibold transition-colors',
                  lowOnly
                    ? 'border-warning bg-warning/10 text-warning'
                    : 'border-line bg-surface text-ink-600 hover:border-brand-500 hover:text-brand-700',
                )}
              >
                Low stock only
              </button>
              <button
                type="button"
                aria-pressed={outOnly}
                onClick={toggleOut}
                className={cn(
                  'h-10 rounded-md border px-3 text-sm font-semibold transition-colors',
                  outOnly
                    ? 'border-danger bg-danger/10 text-danger'
                    : 'border-line bg-surface text-ink-600 hover:border-brand-500 hover:text-brand-700',
                )}
              >
                Out of stock only
              </button>
            </div>
          </div>

          <p className="border-b border-line bg-canvas/60 px-4 py-2 text-xs text-ink-600">
            Products with inventory tracking turned off are not listed here — manage them on the
            Products screen.
          </p>

          {levelsError ? (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <p className="text-sm text-danger">{levelsError}</p>
              <Button variant="secondary" onClick={() => void loadLevels()}>
                Try again
              </Button>
            </div>
          ) : levelsLoading ? (
            <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-600">
              <Spinner /> Loading stock levels…
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <InventoryIcon className="h-7 w-7" />
              </div>
              <p className="text-sm font-medium text-ink-900">No tracked products match these filters.</p>
              <p className="max-w-sm text-sm text-ink-600">
                Adjust the search or filters, or turn on inventory tracking for a product.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[56rem] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-400">
                    <th className="px-4 py-3 font-semibold">Product</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold">State</th>
                    <th className="px-4 py-3 text-right font-semibold">On hand</th>
                    <th className="px-4 py-3 text-right font-semibold">Threshold</th>
                    <th className="px-4 py-3 text-right font-semibold">Stock value</th>
                    <th className="px-4 py-3 font-semibold">Last movement</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const badge = STOCK_BADGE[row.stockState]
                    return (
                      <tr
                        key={row.productId}
                        className="border-b border-line last:border-0 hover:bg-canvas/70"
                      >
                        <td className="px-4 py-3">
                          <p className="font-medium text-ink-900">{row.name}</p>
                          <p className="text-xs text-ink-400">{row.sku}</p>
                        </td>
                        <td className="px-4 py-3 text-ink-600">{row.categoryName}</td>
                        <td className="px-4 py-3">
                          <Badge tone={badge.tone}>{badge.label}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink-900">
                          {row.stockQty}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-ink-600">
                          {row.lowStockThreshold}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-ink-900">
                          {formatCentavos(row.stockValueCentavos)}
                        </td>
                        <td className="px-4 py-3 text-ink-600">
                          {formatTimestamp(row.lastMovementAt)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end">
                            {canAdjust && (
                              <Button
                                size="sm"
                                variant="secondary"
                                iconLeft={<EditIcon className="h-3.5 w-3.5" />}
                                onClick={() => setAdjusting(row)}
                              >
                                Adjust
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
            <div className="w-56">
              <Select
                label="Product"
                value={movementProduct}
                onChange={(event) => {
                  setMovementProduct(event.target.value)
                  resetMovementPage()
                }}
              >
                <option value="all">All products</option>
                {movementProducts.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                    {product.isActive ? '' : ' (archived)'}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-44">
              <Select
                label="Type"
                value={movementType}
                onChange={(event) => {
                  setMovementType(event.target.value)
                  resetMovementPage()
                }}
              >
                <option value="all">All types</option>
                {INVENTORY_MOVEMENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {MOVEMENT_TYPE_LABELS[type]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-40">
              <TextField
                label="From"
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(event) => {
                  setFromDate(event.target.value)
                  resetMovementPage()
                }}
              />
            </div>
            <div className="w-40">
              <TextField
                label="To"
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(event) => {
                  setToDate(event.target.value)
                  resetMovementPage()
                }}
              />
            </div>
          </div>

          {movementsError ? (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <p className="text-sm text-danger">{movementsError}</p>
              <Button variant="secondary" onClick={() => void loadMovements()}>
                Try again
              </Button>
            </div>
          ) : movementsLoading ? (
            <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-600">
              <Spinner /> Loading movements…
            </div>
          ) : movements.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <InventoryIcon className="h-7 w-7" />
              </div>
              <p className="text-sm font-medium text-ink-900">No movements match these filters.</p>
              <p className="max-w-sm text-sm text-ink-600">
                Adjust the product, type or date range to see more of the ledger.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[58rem] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-400">
                      <th className="px-4 py-3 font-semibold">Date / time</th>
                      <th className="px-4 py-3 font-semibold">Product</th>
                      <th className="px-4 py-3 font-semibold">Type</th>
                      <th className="px-4 py-3 text-right font-semibold">Change</th>
                      <th className="px-4 py-3 text-right font-semibold">Before → after</th>
                      <th className="px-4 py-3 font-semibold">Reason</th>
                      <th className="px-4 py-3 font-semibold">Actor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((movement) => (
                      <tr
                        key={movement.id}
                        className="border-b border-line last:border-0 hover:bg-canvas/70"
                      >
                        <td className="whitespace-nowrap px-4 py-3 text-ink-600">
                          {formatTimestamp(movement.createdAt)}
                        </td>
                        <td className="px-4 py-3 font-medium text-ink-900">
                          {movement.productName}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={MOVEMENT_TONE[movement.type]}>
                            {MOVEMENT_TYPE_LABELS[movement.type]}
                          </Badge>
                        </td>
                        <td
                          className={cn(
                            'px-4 py-3 text-right font-semibold tabular-nums',
                            movement.quantityDelta > 0
                              ? 'text-success'
                              : movement.quantityDelta < 0
                                ? 'text-danger'
                                : 'text-ink-400',
                          )}
                        >
                          {signedDelta(movement.quantityDelta)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-ink-900">
                          {movement.stockBefore} → {movement.stockAfter}
                        </td>
                        <td className="max-w-[16rem] px-4 py-3 text-ink-600">
                          {movement.reason ?? '—'}
                        </td>
                        <td className="px-4 py-3 text-ink-600">{movement.userName ?? 'System'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3">
                <p className="text-sm text-ink-600">
                  Showing <span className="font-semibold tabular-nums">{firstShown}</span>–
                  <span className="font-semibold tabular-nums">{lastShown}</span> of{' '}
                  <span className="font-semibold tabular-nums">{movementTotal}</span>
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    iconLeft={<ChevronLeftIcon className="h-4 w-4" />}
                    disabled={movementOffset === 0}
                    onClick={() => setMovementOffset((value) => Math.max(0, value - movementLimit))}
                  >
                    Previous
                  </Button>
                  <span className="text-sm tabular-nums text-ink-600">
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    iconRight={<ChevronRightIcon className="h-4 w-4" />}
                    disabled={movementOffset + movementLimit >= movementTotal}
                    onClick={() => setMovementOffset((value) => value + movementLimit)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </Card>
      )}

      <AdjustStockModal
        open={adjusting !== null}
        row={adjusting}
        onClose={() => {
          setAdjusting(null)
          // A stale-balance CONFLICT closes the modal; refresh so the manager
          // sees the quantity that actually changed.
          void loadLevels()
        }}
        onSaved={() => {
          setAdjusting(null)
          void loadLevels()
        }}
      />

      <ReconcileDialog open={reconcileOpen} onClose={() => setReconcileOpen(false)} />
    </div>
  )
}
