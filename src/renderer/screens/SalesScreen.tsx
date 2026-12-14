import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PaymentMethod } from '@shared/constants'
import type { CartLine } from '@shared/cart'
import { MAX_MONEY_CENTAVOS, parseMoneyToCentavos } from '@shared/money'
import {
  NO_DISCOUNT,
  cashChangeCentavos,
  computeCartTotals,
  discountLabel,
  taxLabel,
} from '@shared/pricing'
import type { DiscountConfig, TaxConfig } from '@shared/pricing'
import {
  CASH_TOO_LARGE_MESSAGE,
  cashShortfallMessage,
  normalizePaymentReference,
  paymentReferenceError,
} from '@shared/sales'
import { buildDraftReceipt } from '@shared/receipt'
import type { ReceiptDTO, ReceiptFormat } from '@shared/receipt'
import type { Category, Product, SalesContext } from '@shared/types'
import { useSessionStore } from '../stores/session.store'
import { cartCount, useCartStore } from '../stores/cart.store'
import type { CompletedSale } from '../stores/cart.store'
import { toast, useToastStore } from '../stores/toast.store'
import { api, ApiError } from '../lib/api'
import { Button } from '../components/ui/Button'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Spinner } from '../components/ui/Spinner'
import { ProductGrid } from './sales/ProductGrid'
import { CartPanel } from './sales/CartPanel'
import { PaymentSection } from './sales/PaymentSection'
import { ReceiptPreview } from './sales/ReceiptPreview'
import { DiscountDialog } from './sales/DiscountDialog'
import { SaleSuccessDialog } from './sales/SaleSuccessDialog'

const EMPTY_TAX: TaxConfig = { enabled: false, rateBp: 0, inclusive: false }

type BannerKind = 'STALE' | 'STOCK' | 'ERROR'

interface BannerState {
  kind: BannerKind
  message: string
  detail?: string
}

/**
 * Products whose price changed, or that were archived/removed, since they were
 * added to the cart. The service returns only a generic `CART_STALE`; the names
 * are derived here so the banner can point at the affected lines.
 */
function staleProductNames(lines: readonly CartLine[], products: readonly Product[]): string[] {
  const byId = new Map(products.map((product) => [product.id, product]))
  const names: string[] = []
  for (const line of lines) {
    const product = byId.get(line.productId)
    if (!product || !product.isActive || product.priceCentavos !== line.unitPriceCentavos) {
      names.push(line.name)
    }
  }
  return names
}

/**
 * The locked three-column Sales screen (ui-design §6, feature 03).
 * LEFT products · CENTER cart + payment · RIGHT live receipt.
 * The cart is renderer-only memory; main recomputes and persists every sale.
 */
export function SalesScreen() {
  const session = useSessionStore((state) => state.session)
  const lines = useCartStore((state) => state.lines)
  const discount = useCartStore((state) => state.discount)
  const lastSale = useCartStore((state) => state.lastSale)
  const add = useCartStore((state) => state.add)
  const increment = useCartStore((state) => state.increment)
  const decrement = useCartStore((state) => state.decrement)
  const setQuantityText = useCartStore((state) => state.setQuantityText)
  const remove = useCartStore((state) => state.remove)
  const restore = useCartStore((state) => state.restore)
  const clearCart = useCartStore((state) => state.clear)
  const setDiscount = useCartStore((state) => state.setDiscount)
  const reconcileWith = useCartStore((state) => state.reconcileWith)
  const completeSale = useCartStore((state) => state.completeSale)

  const [context, setContext] = useState<SalesContext | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [bootLoading, setBootLoading] = useState(true)
  const [bootError, setBootError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [filterQuery, setFilterQuery] = useState('')
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null)
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null)

  const [method, setMethod] = useState<PaymentMethod>('CASH')
  const [tenderedText, setTenderedText] = useState('')
  const [reference, setReference] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [exporting, setExporting] = useState<ReceiptFormat | null>(null)
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({})
  const [submitFields, setSubmitFields] = useState<Record<string, string>>({})
  const [banner, setBanner] = useState<BannerState | null>(null)

  const [discountOpen, setDiscountOpen] = useState(false)
  const [clearOpen, setClearOpen] = useState(false)
  const [successOpen, setSuccessOpen] = useState(false)

  const [now, setNow] = useState(() => new Date())

  const searchRef = useRef<HTMLInputElement>(null)
  const cashInputRef = useRef<HTMLInputElement>(null)
  const paymentSectionRef = useRef<HTMLElement>(null)
  const pulseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlight = useRef(false)

  const itemCount = cartCount(lines)
  const tax: TaxConfig = context?.tax ?? EMPTY_TAX
  const totals = useMemo(() => computeCartTotals(lines, discount, tax), [lines, discount, tax])

  const bootstrap = useCallback(async () => {
    setBootLoading(true)
    setBootError(null)
    try {
      const [salesContext, productRows, categoryRows] = await Promise.all([
        api.salesContext(),
        api.productsList({ active: true }),
        api.categoriesList({}),
      ])
      setContext(salesContext)
      setProducts(productRows)
      setCategories(categoryRows)
    } catch (caught) {
      setBootError(
        caught instanceof ApiError ? caught.message : 'The Sales screen could not be loaded.',
      )
    } finally {
      setBootLoading(false)
    }
  }, [])

  const refreshCatalog = useCallback(async (): Promise<Product[]> => {
    const [productRows, categoryRows] = await Promise.all([
      api.productsList({ active: true }),
      api.categoriesList({}),
    ])
    setProducts(productRows)
    setCategories(categoryRows)
    return productRows
  }, [])

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  useEffect(() => {
    const id = setTimeout(() => setFilterQuery(search), 150)
    return () => clearTimeout(id)
  }, [search])

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])

  useEffect(
    () => () => {
      if (pulseTimer.current) clearTimeout(pulseTimer.current)
    },
    [],
  )

  function resetErrors(): void {
    setBanner(null)
    setLineErrors({})
    setSubmitFields({})
  }

  function flashSelected(productId: string): void {
    setSelectedProductId(productId)
    if (pulseTimer.current) clearTimeout(pulseTimer.current)
    pulseTimer.current = setTimeout(() => setSelectedProductId(null), 150)
  }

  function handleAdd(product: Product): void {
    resetErrors()
    flashSelected(product.id)
    add(product)
  }

  function handleSearchEnter(product: Product | null): void {
    if (product) handleAdd(product)
  }

  function handleIncrement(productId: string): void {
    resetErrors()
    increment(productId)
  }

  function handleDecrement(productId: string): void {
    resetErrors()
    decrement(productId)
  }

  function handleQuantityText(productId: string, text: string): string | null {
    resetErrors()
    return setQuantityText(productId, text)
  }

  function handleRemove(productId: string): void {
    resetErrors()
    const removed = remove(productId)
    if (!removed) return
    toast.undo(`Removed ${removed.name}.`, () => restore(removed))
  }

  function handleClear(): void {
    if (lines.length === 0) return
    setClearOpen(true)
  }

  function confirmClear(): void {
    clearCart()
    resetErrors()
    setClearOpen(false)
    toast.info('Order cleared.')
  }

  function applyDiscount(next: DiscountConfig): void {
    resetErrors()
    setDiscount(next)
    setDiscountOpen(false)
    if (next.type === 'NONE') toast.info('Discount removed.')
    else toast.success('Discount applied.')
  }

  function removeDiscount(): void {
    resetErrors()
    setDiscount(NO_DISCOUNT)
    toast.info('Discount removed.')
  }

  const tenderedCentavos = useMemo(
    () => (tenderedText.trim() === '' ? null : parseMoneyToCentavos(tenderedText)),
    [tenderedText],
  )

  let amountError: string | null =
    submitFields['payment.amountTenderedCentavos'] ?? submitFields['amountTenderedCentavos'] ?? null
  if (method === 'CASH' && tenderedText.trim() !== '') {
    if (tenderedCentavos === null) {
      amountError = 'Enter an amount like 400 or 400.00.'
    } else if (tenderedCentavos > MAX_MONEY_CENTAVOS) {
      amountError = CASH_TOO_LARGE_MESSAGE
    } else if (tenderedCentavos < totals.totalCentavos) {
      amountError = cashShortfallMessage(totals.totalCentavos, tenderedCentavos)
    }
  }

  const localReferenceError = method !== 'CASH' ? paymentReferenceError(reference) : null
  const referenceError =
    localReferenceError ??
    submitFields['payment.reference'] ??
    submitFields['reference'] ??
    null

  const changeCentavos =
    method === 'CASH' && tenderedCentavos !== null
      ? cashChangeCentavos(totals.totalCentavos, tenderedCentavos)
      : null

  const cashCovered =
    method !== 'CASH' ||
    (tenderedCentavos === null
      ? totals.totalCentavos === 0 && tenderedText.trim() === ''
      : tenderedCentavos >= totals.totalCentavos &&
        tenderedCentavos <= MAX_MONEY_CENTAVOS)
  const canComplete =
    context !== null &&
    lines.length > 0 &&
    !submitting &&
    cashCovered &&
    localReferenceError === null

  const draftReceipt = useMemo<ReceiptDTO | null>(() => {
    if (!context) return null
    return buildDraftReceipt({
      store: context.store,
      createdAt: now.toISOString(),
      cashierName: session?.user.fullName ?? '',
      paymentMethod: method,
      amountTenderedCentavos: method === 'CASH' ? tenderedCentavos : null,
      changeCentavos,
      reference: method === 'CASH' ? null : normalizePaymentReference(reference),
      items: lines.map((line) => ({
        name: line.name,
        sku: line.sku,
        quantity: line.quantity,
        unitPriceCentavos: line.unitPriceCentavos,
      })),
      discount,
      tax,
      totals,
    })
  }, [
    context,
    now,
    session,
    method,
    tenderedCentavos,
    changeCentavos,
    reference,
    lines,
    discount,
    tax,
    totals,
  ])

  async function handleComplete(): Promise<void> {
    if (inFlight.current || !context || !canComplete) return
    inFlight.current = true
    setSubmitting(true)
    resetErrors()

    const snapshotLines = lines.map((line) => ({ ...line }))
    const saleDiscount = discount
    const saleTax = tax
    const saleMethod = method
    const saleReference =
      saleMethod === 'CASH' ? null : normalizePaymentReference(reference)
    const tenderedForSale =
      saleMethod === 'CASH'
        ? totals.totalCentavos === 0 && tenderedCentavos === null
          ? 0
          : (tenderedCentavos ?? 0)
        : null

    try {
      const result = await api.salesFinalize({
        items: lines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
        discount: { type: saleDiscount.type, value: saleDiscount.value },
        expected: {
          subtotalCentavos: totals.subtotalCentavos,
          discountCentavos: totals.discountCentavos,
          taxCentavos: totals.taxCentavos,
          totalCentavos: totals.totalCentavos,
        },
        payment:
          saleMethod === 'CASH'
            ? { method: saleMethod, amountTenderedCentavos: tenderedForSale ?? 0 }
            : {
                method: saleMethod,
                ...(saleReference ? { reference: saleReference } : {}),
              },
      })

      // Prefer the stored projection; fall back to the local snapshot if the
      // read fails, so a successful sale is never blocked by receipt retrieval.
      let receipt: ReceiptDTO
      try {
        const detail = await api.salesGet({ saleId: result.saleId })
        receipt = detail.receipt
      } catch {
        receipt = buildDraftReceipt({
          store: context.store,
          receiptNo: result.receiptNo,
          status: 'PAID',
          createdAt: new Date().toISOString(),
          cashierName: session?.user.fullName ?? '',
          paymentMethod: saleMethod,
          amountTenderedCentavos: saleMethod === 'CASH' ? tenderedForSale : null,
          changeCentavos: result.changeCentavos,
          reference: saleReference,
          items: snapshotLines.map((line) => ({
            name: line.name,
            sku: line.sku,
            quantity: line.quantity,
            unitPriceCentavos: line.unitPriceCentavos,
          })),
          discount: saleDiscount,
          tax: saleTax,
          totals: {
            subtotalCentavos: result.subtotalCentavos,
            discountCentavos: result.discountCentavos,
            taxCentavos: result.taxCentavos,
            taxableBaseCentavos: result.totalCentavos,
            totalCentavos: result.totalCentavos,
          },
        })
      }

      const completed: CompletedSale = {
        result,
        receipt,
        paymentMethod: saleMethod,
        amountTenderedCentavos: saleMethod === 'CASH' ? tenderedForSale : null,
        reference: saleReference,
        lines: snapshotLines,
        discount: saleDiscount,
        tax: saleTax,
        cashierName: session?.user.fullName ?? '',
        createdAt: receipt.createdAt,
      }

      completeSale(completed)
      setMethod('CASH')
      setTenderedText('')
      setReference('')
      setSuccessOpen(true)
      toast.success(`Sale ${result.receiptNo} completed.`)

      // Refresh prices/stock so the next sale sees current data (FR-SALES-33).
      try {
        const productRows = await refreshCatalog()
        reconcileWith(productRows)
      } catch {
        // The grid refresh is best-effort; the sale itself is already saved.
      }
    } catch (caught) {
      if (!(caught instanceof ApiError)) {
        setBanner({
          kind: 'ERROR',
          message: 'The sale was not saved. Nothing was charged or deducted.',
        })
        return
      }

      switch (caught.code) {
        case 'CART_STALE': {
          let names: string[] = []
          try {
            const productRows = await refreshCatalog()
            names = staleProductNames(snapshotLines, productRows)
          } catch {
            // If the refresh fails the banner still offers another attempt.
          }
          setBanner({
            kind: 'STALE',
            message: caught.message,
            ...(names.length > 0 ? { detail: names.join(', ') } : {}),
          })
          toast.error(caught.message)
          break
        }
        case 'INSUFFICIENT_STOCK': {
          setLineErrors(caught.fields ?? {})
          setBanner({ kind: 'STOCK', message: caught.message })
          toast.error(caught.message)
          void refreshCatalog().catch(() => {})
          break
        }
        case 'DISCOUNT_LIMIT':
        case 'VALIDATION_ERROR': {
          setSubmitFields(caught.fields ?? {})
          const detail = Object.values(caught.fields ?? {})[0]
          setBanner({
            kind: 'ERROR',
            message: caught.message,
            ...(detail && detail !== caught.message ? { detail } : {}),
          })
          toast.error(caught.message)
          break
        }
        default:
          setBanner({
            kind: 'ERROR',
            message:
              caught.code === 'DB_ERROR'
                ? 'The sale was not saved. Nothing was charged or deducted.'
                : caught.message,
          })
          toast.error(caught.message)
      }
    } finally {
      inFlight.current = false
      setSubmitting(false)
    }
  }

  async function handleExport(format: ReceiptFormat): Promise<void> {
    if (!lastSale) return
    setExporting(format)
    try {
      const result = await api.receiptExport({
        saleId: lastSale.result.saleId,
        format,
      })
      if (result.cancelled) return
      useToastStore.getState().push('success', `Saved ${result.path}`, {
        action: {
          label: 'Show in folder',
          onAct: () => {
            void api
              .receiptShowInFolder({ path: result.path })
              .catch(() => toast.error('The file location could not be opened.'))
          },
        },
        durationMs: 8_000,
      })
    } catch (caught) {
      const message =
        caught instanceof ApiError ? caught.message : 'Could not save the file. Choose another location.'
      if (format === 'pdf') {
        useToastStore.getState().push('error', message, {
          action: {
            label: 'Save PNG',
            onAct: () => {
              void handleExport('png')
            },
          },
          durationMs: 10_000,
        })
      } else {
        toast.error(message)
      }
    } finally {
      setExporting(null)
    }
  }

  async function handleRefreshCart(): Promise<void> {
    try {
      const productRows = await refreshCatalog()
      const result = reconcileWith(productRows)
      resetErrors()
      if (result.removed.length > 0) {
        toast.info(`Removed ${result.removed.join(', ')} — no longer available.`)
      }
      if (result.clamped.length > 0) {
        toast.info(`Quantity reduced for ${result.clamped.join(', ')} — stock changed.`)
      }
      if (result.removed.length === 0 && result.clamped.length === 0) {
        toast.success('Cart refreshed.')
      }
    } catch {
      toast.error('The cart could not be refreshed. Please try again.')
    }
  }

  // F2 search, F4 payment, Ctrl/Cmd+Backspace clear (FR-SALES-38). Escape is
  // owned by the open dialog; the success dialog's primary button owns Enter.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (discountOpen || clearOpen || successOpen) return
      if (event.key === 'F2') {
        event.preventDefault()
        searchRef.current?.focus()
        return
      }
      if (event.key === 'F4') {
        event.preventDefault()
        if (method === 'CASH') cashInputRef.current?.focus()
        else paymentSectionRef.current?.focus()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Backspace') {
        if (lines.length === 0) return
        event.preventDefault()
        setClearOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [method, lines.length, discountOpen, clearOpen, successOpen])

  if (bootLoading && !context) {
    return (
      <div className="flex h-[calc(100vh-104px)] items-center justify-center text-brand-700">
        <h1 className="sr-only">Sales</h1>
        <div className="flex flex-col items-center gap-3">
          <Spinner className="h-7 w-7" />
          <p className="text-sm font-medium text-ink-600">Preparing the sales screen…</p>
        </div>
      </div>
    )
  }

  if (bootError || !context) {
    return (
      <div className="flex h-[calc(100vh-104px)] items-center justify-center">
        <h1 className="sr-only">Sales</h1>
        <div className="max-w-md rounded-lg border border-danger/30 bg-surface p-6 text-center">
          <p className="text-sm font-medium text-danger">
            {bootError ?? 'The Sales screen could not be loaded.'}
          </p>
          <Button className="mt-4" onClick={() => void bootstrap()}>
            Try again
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="relative grid h-[calc(100vh-104px)] grid-cols-[minmax(0,1fr)_392px_360px] gap-4">
      <h1 className="sr-only">Sales</h1>
      <ProductGrid
        products={products}
        categories={categories}
        loading={bootLoading}
        error={null}
        search={search}
        filterQuery={filterQuery}
        onSearchChange={setSearch}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={setSelectedCategoryId}
        onAdd={handleAdd}
        onRetry={() => void bootstrap()}
        searchRef={searchRef}
        onSearchEnter={handleSearchEnter}
        selectedProductId={selectedProductId}
      />

      <div className="flex min-h-0 min-w-0 flex-col gap-4">
        {banner ? (
          <div
            role="alert"
            className={
              banner.kind === 'STALE'
                ? 'shrink-0 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2'
                : 'shrink-0 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2'
            }
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink-900">
                  {banner.kind === 'STALE'
                    ? 'Some items changed'
                    : banner.kind === 'STOCK'
                      ? 'Not enough stock'
                      : 'Sale not completed'}
                </p>
                <p className="mt-0.5 text-xs text-ink-600">{banner.message}</p>
                {banner.detail ? (
                  <p className="mt-0.5 text-[11px] font-medium text-ink-900">
                    {banner.kind === 'STALE' ? `Affected: ${banner.detail}` : banner.detail}
                  </p>
                ) : null}
              </div>
              {banner.kind === 'STALE' ? null : (
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  aria-label="Dismiss message"
                  className="shrink-0 rounded p-1 text-ink-400 hover:text-ink-900"
                >
                  ×
                </button>
              )}
            </div>
            {banner.kind === 'STALE' ? (
              <div className="mt-2 flex items-center gap-2">
                <Button size="sm" onClick={() => void handleRefreshCart()}>
                  Refresh cart
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setBanner(null)}>
                  Cancel
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        <CartPanel
          lines={lines}
          itemCount={itemCount}
          subtotalCentavos={totals.subtotalCentavos}
          discountCentavos={totals.discountCentavos}
          taxCentavos={totals.taxCentavos}
          totalCentavos={totals.totalCentavos}
          discountLabelText={discount.type === 'NONE' ? null : discountLabel(discount)}
          taxLabelText={taxLabel(tax)}
          lineErrors={lineErrors}
          onIncrement={handleIncrement}
          onDecrement={handleDecrement}
          onQuantityText={handleQuantityText}
          onRemove={handleRemove}
        />

        <PaymentSection
          method={method}
          onMethodChange={(next) => {
            resetErrors()
            setMethod(next)
          }}
          tenderedText={tenderedText}
          onTenderedTextChange={(value) => {
            setSubmitFields({})
            setTenderedText(value)
          }}
          reference={reference}
          onReferenceChange={(value) => {
            setSubmitFields({})
            setReference(value)
          }}
          totalCentavos={totals.totalCentavos}
          changeCentavos={changeCentavos}
          amountError={amountError}
          referenceError={referenceError}
          submitting={submitting}
          canComplete={canComplete}
          onComplete={() => void handleComplete()}
          onClear={handleClear}
          canClear={lines.length > 0}
          cashInputRef={cashInputRef}
          sectionRef={paymentSectionRef}
          onAddDiscount={() => setDiscountOpen(true)}
          onRemoveDiscount={removeDiscount}
          discountApplied={discount.type !== 'NONE'}
          discountLabelText={discount.type === 'NONE' ? null : discountLabel(discount)}
          capPercent={context.discountCapPercent}
        />
      </div>

      {draftReceipt ? (
        <ReceiptPreview
          draft={draftReceipt}
          lastSale={lastSale}
          exporting={exporting}
          onExport={(format) => void handleExport(format)}
        />
      ) : null}

      <DiscountDialog
        key={discountOpen ? 'discount-open' : 'discount-closed'}
        open={discountOpen}
        subtotalCentavos={totals.subtotalCentavos}
        tax={context.tax}
        capPercent={context.discountCapPercent}
        initial={discount}
        onApply={applyDiscount}
        onClose={() => setDiscountOpen(false)}
      />

      <ConfirmDialog
        open={clearOpen}
        title="Clear this order?"
        message="This removes every item from the current order. This cannot be undone."
        confirmLabel="Clear order"
        tone="danger"
        onConfirm={confirmClear}
        onCancel={() => setClearOpen(false)}
      />

      <SaleSuccessDialog
        open={successOpen}
        sale={lastSale}
        onNewSale={() => {
          setSuccessOpen(false)
          searchRef.current?.focus()
        }}
        onClose={() => setSuccessOpen(false)}
      />
    </div>
  )
}
