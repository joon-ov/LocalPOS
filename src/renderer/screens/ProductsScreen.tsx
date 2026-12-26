import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSessionStore } from '../stores/session.store'
import { toast } from '../stores/toast.store'
import { api, ApiError } from '../lib/api'
import { cn } from '../lib/cn'
import { formatCentavos } from '@shared/money'
import type { Category, Product, ProductGroup } from '@shared/types'
import type { StockState } from '@shared/products'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Select } from '../components/ui/Select'
import { Spinner } from '../components/ui/Spinner'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import {
  ArchiveIcon,
  EditIcon,
  PlusIcon,
  RestoreIcon,
  SearchIcon,
  TagIcon,
  TrashIcon,
} from '../components/ui/icons'
import { ProductImage } from '../components/ProductImage'
import { ProductFormModal } from './products/ProductFormModal'
import { GroupFormModal } from './products/GroupFormModal'
import { CategoriesDialog } from './products/CategoriesDialog'

type StatusFilter = 'active' | 'archived' | 'all'

const STOCK_BADGE: Record<StockState, { tone: 'success' | 'warning' | 'danger' | 'neutral'; label: string }> = {
  IN_STOCK: { tone: 'success', label: 'In stock' },
  LOW: { tone: 'warning', label: 'Low stock' },
  OUT: { tone: 'danger', label: 'Out of stock' },
  UNTRACKED: { tone: 'neutral', label: 'Not tracked' },
}

interface PendingAction {
  kind: 'archive' | 'restore' | 'delete'
  product: Product
}

interface PendingGroupAction {
  kind: 'archive' | 'restore' | 'delete'
  group: ProductGroup
}

export function ProductsScreen() {
  const session = useSessionStore((state) => state.session)
  const canDelete = session?.permissions.includes('products.delete') ?? false
  const canManage = session?.permissions.includes('products.manage') ?? false

  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [groups, setGroups] = useState<ProductGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [status, setStatus] = useState<StatusFilter>('active')

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [groupFormOpen, setGroupFormOpen] = useState(false)
  const [editingGroup, setEditingGroup] = useState<ProductGroup | null>(null)
  const [categoriesOpen, setCategoriesOpen] = useState(false)

  const [pending, setPending] = useState<PendingAction | null>(null)
  const [pendingGroup, setPendingGroup] = useState<PendingGroupAction | null>(null)
  const [acting, setActing] = useState(false)

  const requestId = useRef(0)

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), 250)
    return () => clearTimeout(id)
  }, [query])

  const loadProducts = useCallback(async () => {
    const current = requestId.current + 1
    requestId.current = current
    setLoading(true)
    setLoadError(null)
    try {
      const input =
        status === 'all'
          ? { includeArchived: true }
          : status === 'archived'
            ? { active: false }
            : {}
      const rows = await api.productsList({
        ...input,
        query: debouncedQuery || undefined,
        categoryId: categoryFilter === 'all' ? undefined : categoryFilter,
      })
      if (requestId.current === current) setProducts(rows)
    } catch (caught) {
      if (requestId.current === current) {
        setLoadError(caught instanceof ApiError ? caught.message : 'Products could not be loaded.')
      }
    } finally {
      if (requestId.current === current) setLoading(false)
    }
  }, [status, debouncedQuery, categoryFilter])

  const loadGroups = useCallback(async () => {
    try {
      const rows = await api.groupsList(
        status === 'active' ? {} : { includeArchived: true },
      )
      setGroups(rows.filter((group) => status !== 'archived' || !group.isActive))
    } catch {
      setGroups([])
    }
  }, [status])

  const loadCategories = useCallback(async () => {
    try {
      const rows = await api.categoriesList({ includeArchived: true })
      setCategories(rows)
    } catch {
      // The product list still works; category labels come from each product.
    }
  }, [])

  useEffect(() => {
    void loadProducts()
  }, [loadProducts])

  useEffect(() => {
    void loadGroups()
  }, [loadGroups])

  useEffect(() => {
    void loadCategories()
  }, [loadCategories])

  const activeCategories = useMemo(() => categories.filter((c) => c.isActive), [categories])

  function openCreate(): void {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(product: Product): void {
    setEditing(product)
    setFormOpen(true)
  }

  function reloadAll(): Promise<void[]> {
    return Promise.all([loadProducts(), loadGroups(), loadCategories()])
  }

  async function handleSaved(product: Product, mode: 'create' | 'edit'): Promise<void> {
    setFormOpen(false)
    setEditing(null)
    toast.success(
      mode === 'create'
        ? 'Product created'
        : product.groupId
          ? 'Variant updated'
          : 'Product updated',
    )
    if (mode === 'create' && status === 'archived') setStatus('active')
    await reloadAll()
  }

  function openCreateGroup(): void {
    setEditingGroup(null)
    setGroupFormOpen(true)
  }

  function openEditGroup(group: ProductGroup): void {
    setEditingGroup(group)
    setGroupFormOpen(true)
  }

  async function handleGroupSaved(_group: ProductGroup, mode: 'create' | 'edit'): Promise<void> {
    setGroupFormOpen(false)
    setEditingGroup(null)
    toast.success(mode === 'create' ? 'Product group created' : 'Product group updated')
    if (mode === 'create' && status === 'archived') setStatus('active')
    await reloadAll()
  }

  async function handleEditVariant(product: Product): Promise<void> {
    setEditing(product)
    setFormOpen(true)
  }

  async function handleCategoryCreated(category: Category): Promise<void> {
    setCategories((previous) => [...previous, category])
    await loadCategories()
  }

  async function confirmPending(): Promise<void> {
    if (!pending && !pendingGroup) return
    setActing(true)
    try {
      if (pending) {
        if (pending.kind === 'delete') {
          await api.productsDelete({ id: pending.product.id })
          toast.success('Product deleted')
        } else {
          await api.productsSetActive({
            id: pending.product.id,
            active: pending.kind === 'restore',
          })
          toast.success(pending.kind === 'restore' ? 'Product restored' : 'Product archived')
        }
      } else if (pendingGroup) {
        if (pendingGroup.kind === 'delete') {
          await api.groupsDelete({ id: pendingGroup.group.id })
          toast.success('Product group deleted')
        } else {
          if (pendingGroup.kind === 'archive') {
            await api.groupsArchive({ id: pendingGroup.group.id })
          } else {
            await api.groupsRestore({ id: pendingGroup.group.id })
          }
          toast.success(
            pendingGroup.kind === 'restore' ? 'Product group restored' : 'Product group archived',
          )
        }
      }
      setPending(null)
      setPendingGroup(null)
      await reloadAll()
    } catch (caught) {
      toast.error(caught instanceof ApiError ? caught.message : 'That action could not be completed.')
    } finally {
      setActing(false)
    }
  }

  const statusOptions: { value: StatusFilter; label: string }[] = [
    { value: 'active', label: 'Active' },
    { value: 'archived', label: 'Archived' },
    { value: 'all', label: 'All' },
  ]

  const totalShown = products.length

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-brand-900">Products</h1>
          <p className="mt-1 text-sm text-ink-600">
            Maintain the catalog the Sales screen sells from. Archived products stay in history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            iconLeft={<TagIcon className="h-4 w-4" />}
            onClick={() => setCategoriesOpen(true)}
          >
            Manage categories
          </Button>
          {canManage ? (
            <Button
              variant="secondary"
              iconLeft={<PlusIcon className="h-4 w-4" />}
              onClick={openCreateGroup}
            >
              New product group
            </Button>
          ) : null}
          <Button iconLeft={<PlusIcon className="h-4 w-4" />} onClick={openCreate}>
            New product
          </Button>
        </div>
      </div>

      {canManage && groups.length > 0 ? (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-ink-900">Product groups</h2>
              <p className="text-xs text-ink-600">
                Shared name, category and {status === 'active' ? 'active ' : ''}options sold
                individually.
              </p>
            </div>
          </div>
          <div className="divide-y divide-line">
            {groups.map((group) => (
              <div
                key={group.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-canvas/70"
              >
                <div className="flex items-center gap-3">
                  <ProductImage
                    imagePath={group.imagePath}
                    thumbPath={group.thumbPath}
                    name={group.name}
                    className="h-10 w-10 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-ink-900">{group.name}</p>
                      <Badge tone={group.isActive ? 'success' : 'neutral'}>
                        {group.isActive ? 'Active' : 'Archived'}
                      </Badge>
                    </div>
                    <p className="text-xs text-ink-400">
                      {group.optionAxis} · {group.categoryName} · {group.variants.length} variant
                      {group.variants.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditGroup(group)}
                    title="Edit group"
                    aria-label={`Edit group ${group.name}`}
                    className="flex h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                  >
                    <EditIcon className="h-4 w-4" /> Edit group
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingGroup({ kind: group.isActive ? 'archive' : 'restore', group })}
                    title={group.isActive ? 'Archive group' : 'Restore group'}
                    aria-label={`${group.isActive ? 'Archive' : 'Restore'} group ${group.name}`}
                    className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 hover:bg-warning/10 hover:text-warning"
                  >
                    {group.isActive ? (
                      <ArchiveIcon className="h-4 w-4" />
                    ) : (
                      <RestoreIcon className="h-4 w-4" />
                    )}
                  </button>
                  {canDelete && !group.isActive ? (
                    <button
                      type="button"
                      onClick={() => setPendingGroup({ kind: 'delete', group })}
                      title="Delete group"
                      aria-label={`Delete group ${group.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 hover:bg-danger/10 hover:text-danger"
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
          <div className="relative min-w-[14rem] flex-1">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              type="search"
              aria-label="Search products"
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
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                  {category.isActive ? '' : ' (archived)'}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-40">
            <Select
              label="Status"
              value={status}
              onChange={(event) => setStatus(event.target.value as StatusFilter)}
            >
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {loadError ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <p className="text-sm text-danger">{loadError}</p>
            <Button variant="secondary" onClick={() => void loadProducts()}>
              Try again
            </Button>
          </div>
        ) : loading ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-600">
            <Spinner /> Loading products…
          </div>
        ) : totalShown === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <TagIcon className="h-7 w-7" />
            </div>
            <p className="text-sm font-medium text-ink-900">No products match these filters.</p>
            <p className="max-w-sm text-sm text-ink-600">
              Adjust the search or filters, or create your first product.
            </p>
            <Button iconLeft={<PlusIcon className="h-4 w-4" />} onClick={openCreate}>
              New product
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-400">
                  <th className="px-4 py-3 font-semibold">Product</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 text-right font-semibold">Price</th>
                  <th className="px-4 py-3 text-right font-semibold">Cost</th>
                  <th className="px-4 py-3 font-semibold">Stock</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => {
                  const stockBadge = STOCK_BADGE[product.stockState]
                  return (
                    <tr
                      key={product.id}
                      className="border-b border-line last:border-0 hover:bg-canvas/70"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <ProductImage
                            imagePath={product.imagePath}
                            thumbPath={product.thumbPath}
                            name={product.name}
                            className="h-10 w-10 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink-900">{product.name}</p>
                            <p className="truncate text-xs text-ink-400">
                              {product.groupName && product.variantLabel
                                ? `${product.groupName} · ${product.variantLabel} · `
                                : ''}
                              {product.sku}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-ink-600">{product.categoryName}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink-900">
                        {formatCentavos(product.priceCentavos)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink-600">
                        {formatCentavos(product.costCentavos)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          <Badge tone={stockBadge.tone}>{stockBadge.label}</Badge>
                          {product.trackInventory && (
                            <span className="text-xs tabular-nums text-ink-400">
                              {product.stockQty} on hand
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={product.isActive ? 'success' : 'neutral'}>
                          {product.isActive ? 'Active' : 'Archived'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(product)}
                            title="Edit product"
                            aria-label={`Edit ${product.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 transition-colors hover:bg-brand-50 hover:text-brand-700"
                          >
                            <EditIcon className="h-4 w-4" />
                          </button>
                          {product.isActive ? (
                            <button
                              type="button"
                              onClick={() => setPending({ kind: 'archive', product })}
                              title="Archive product"
                              aria-label={`Archive ${product.name}`}
                              className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 transition-colors hover:bg-warning/10 hover:text-warning"
                            >
                              <ArchiveIcon className="h-4 w-4" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPending({ kind: 'restore', product })}
                              title="Restore product"
                              aria-label={`Restore ${product.name}`}
                              className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 transition-colors hover:bg-success/10 hover:text-success"
                            >
                              <RestoreIcon className="h-4 w-4" />
                            </button>
                          )}
                          {canDelete && !product.isActive && (
                            <button
                              type="button"
                              onClick={() => setPending({ kind: 'delete', product })}
                              title="Delete product"
                              aria-label={`Delete ${product.name}`}
                              className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 transition-colors hover:bg-danger/10 hover:text-danger"
                            >
                              <TrashIcon className="h-4 w-4" />
                            </button>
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

      <ProductFormModal
        open={formOpen}
        product={editing}
        categories={activeCategories}
        onClose={() => {
          setFormOpen(false)
          setEditing(null)
        }}
        onSaved={handleSaved}
        onCategoryCreated={handleCategoryCreated}
      />

      <GroupFormModal
        open={groupFormOpen}
        group={editingGroup}
        categories={categories}
        canDelete={canDelete}
        onClose={() => {
          setGroupFormOpen(false)
          setEditingGroup(null)
        }}
        onSaved={handleGroupSaved}
        onEditVariant={handleEditVariant}
        onCategoryCreated={handleCategoryCreated}
      />

      <CategoriesDialog
        open={categoriesOpen}
        categories={categories}
        onClose={() => setCategoriesOpen(false)}
        onChanged={() => void reloadAll()}
      />

      <ConfirmDialog
        open={pending !== null || pendingGroup !== null}
        title={
          pendingGroup
            ? pendingGroup.kind === 'delete'
              ? 'Delete product group?'
              : pendingGroup.kind === 'restore'
                ? 'Restore product group?'
                : 'Archive product group?'
            : pending?.kind === 'delete'
              ? 'Delete product?'
              : pending?.kind === 'restore'
                ? 'Restore product?'
                : 'Archive product?'
        }
        message={
          pendingGroup
            ? pendingGroup.kind === 'delete'
              ? `“${pendingGroup.group.name}” and its unused variants will be permanently removed.`
              : pendingGroup.kind === 'restore'
                ? `“${pendingGroup.group.name}” and its variants will return to the Sales grid.`
                : `“${pendingGroup.group.name}” and all its variants will disappear from the Sales grid but stay in history and reports.`
            : pending?.kind === 'delete'
              ? `“${pending.product.name}” will be permanently removed. This cannot be undone.`
              : pending?.kind === 'restore'
                ? `“${pending.product.name}” will return to the Sales grid.`
                : `“${pending?.product.name ?? ''}” will disappear from the Sales grid but stay in history and reports.`
        }
        confirmLabel={
          (pendingGroup?.kind ?? pending?.kind) === 'delete'
            ? 'Delete'
            : (pendingGroup?.kind ?? pending?.kind) === 'restore'
              ? 'Restore'
              : 'Archive'
        }
        tone={(pendingGroup?.kind ?? pending?.kind) === 'delete' ? 'danger' : 'primary'}
        loading={acting}
        onConfirm={() => void confirmPending()}
        onCancel={() => {
          if (!acting) {
            setPending(null)
            setPendingGroup(null)
          }
        }}
      />
    </div>
  )
}
