import type { RefObject } from 'react'
import type { Category, Product } from '@shared/types'
import { formatCentavos } from '@shared/money'
import { gridVariantName } from '@shared/variants'
import { ProductImage } from '../../components/ProductImage'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Spinner } from '../../components/ui/Spinner'
import { SearchIcon, CloseIcon } from '../../components/ui/icons'
import { cn } from '../../lib/cn'

const ALL_CATEGORIES = 'all'

export interface ProductGridProps {
  products: readonly Product[]
  categories: readonly Category[]
  loading: boolean
  error: string | null
  search: string
  /** Debounced query used for filtering (150 ms after typing). */
  filterQuery: string
  onSearchChange: (value: string) => void
  selectedCategoryId: string | null
  onSelectCategory: (categoryId: string | null) => void
  onAdd: (product: Product) => void
  onRetry: () => void
  searchRef: RefObject<HTMLInputElement | null>
  /** Enter in search adds the first visible result; null when there is none. */
  onSearchEnter: (product: Product | null) => void
  selectedProductId: string | null
}

function stockBadge(product: Product) {
  if (!product.trackInventory) return null
  if (product.stockQty <= 0) return <Badge tone="danger">OUT OF STOCK</Badge>
  if (product.stockState === 'LOW') {
    return <Badge tone="warning">LOW STOCK · {product.stockQty}</Badge>
  }
  return null
}

/** LEFT column of the locked Sales layout (feature 03 §4.2). */
export function ProductGrid({
  products,
  categories,
  loading,
  error,
  search,
  filterQuery,
  onSearchChange,
  selectedCategoryId,
  onSelectCategory,
  onAdd,
  onRetry,
  searchRef,
  onSearchEnter,
  selectedProductId,
}: ProductGridProps) {
  const query = filterQuery.trim().toLowerCase()
  const visibleCategories = categories.filter(
    (category) => category.isActive && category.activeProductCount > 0,
  )
  const visibleProducts = products.filter((product) => {
    if (selectedCategoryId && product.categoryId !== selectedCategoryId) return false
    if (!query) return true
    return (
      product.name.toLowerCase().includes(query) || product.sku.toLowerCase().includes(query)
    )
  })

  return (
    <section
      aria-label="Products"
      className="flex min-h-0 min-w-0 flex-col rounded-lg border border-line bg-surface shadow-card"
    >
      <div className="shrink-0 border-b border-line p-3">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input
            ref={searchRef}
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                onSearchEnter(visibleProducts[0] ?? null)
              }
            }}
            placeholder="Search products or SKU…  (F2)"
            aria-label="Search products"
            className="h-10 w-full rounded-md border border-line bg-canvas pl-9 pr-9 text-sm text-ink-900 transition-colors duration-150 focus:border-brand-600 focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-brand-100"
          />
          {search ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-400 hover:text-ink-900"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5" aria-label="Category filters">
          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            aria-pressed={selectedCategoryId === null}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
              selectedCategoryId === null
                ? 'border-brand-700 bg-brand-700 text-white'
                : 'border-line bg-surface text-ink-600 hover:border-brand-500 hover:text-brand-700',
            )}
          >
            All
          </button>
          {visibleCategories.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => onSelectCategory(category.id)}
              aria-pressed={selectedCategoryId === category.id}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                selectedCategoryId === category.id
                  ? 'border-brand-700 bg-brand-700 text-white'
                  : 'border-line bg-surface text-ink-600 hover:border-brand-500 hover:text-brand-700',
              )}
            >
              {category.name}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-ink-600">
            <Spinner /> Loading products…
          </div>
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-danger">{error}</p>
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
            <p className="text-sm font-medium text-ink-900">No products found</p>
            <p className="text-xs text-ink-600">
              {products.length === 0
                ? 'Add products in the Products screen to start selling.'
                : 'Try another search or category.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(154px,1fr))] gap-3">
            {visibleProducts.map((product) => {
              const outOfStock = product.trackInventory && product.stockQty <= 0
              return (
                <button
                  key={product.id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => onAdd(product)}
                  data-product-id={product.id}
                  aria-label={`Add ${product.name}`}
                  className={cn(
                    'group flex flex-col overflow-hidden rounded-lg border bg-surface text-left transition-all duration-150',
                    outOfStock
                      ? 'cursor-not-allowed border-line opacity-60'
                      : 'border-line hover:-translate-y-0.5 hover:border-brand-500 hover:shadow-pop',
                    selectedProductId === product.id
                      ? 'ring-2 ring-brand-500 ring-offset-1'
                      : 'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                  )}
                >
                  <ProductImage
                    imagePath={product.imagePath}
                    thumbPath={product.thumbPath}
                    name={product.name}
                    className="h-20 w-full"
                    rounded="md"
                  />
                  <div className="flex flex-1 flex-col gap-1 p-2">
                    <p className="line-clamp-2 text-xs font-semibold leading-snug text-ink-900">
                      {gridVariantName(product.name, product.groupName, product.variantLabel)}
                    </p>
                    <p className="mt-auto text-sm font-bold tabular-nums text-brand-800">
                      {formatCentavos(product.priceCentavos)}
                    </p>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="truncate text-[11px] text-ink-400">
                        {product.categoryName}
                      </span>
                      {stockBadge(product)}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}

export { ALL_CATEGORIES }
