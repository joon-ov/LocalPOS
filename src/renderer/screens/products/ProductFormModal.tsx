import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../../lib/api'
import { collectFieldErrors } from '../../lib/validation'
import { cn } from '../../lib/cn'
import { parseMoneyToCentavos } from '@shared/money'
import {
  UNCATEGORIZED_CATEGORY_ID,
  categoryNameError,
} from '@shared/products'
import {
  productCreateInputSchema,
  productUpdateInputSchema,
  variantUpdateInputSchema,
} from '@shared/schemas'
import type { Category, Product } from '@shared/types'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { Select } from '../../components/ui/Select'
import { Switch } from '../../components/ui/Switch'
import { ProductImage } from '../../components/ProductImage'
import { PlusIcon } from '../../components/ui/icons'

export interface ProductFormModalProps {
  open: boolean
  product: Product | null
  categories: Category[]
  onClose: () => void
  onSaved: (product: Product, mode: 'create' | 'edit') => void | Promise<void>
  onCategoryCreated: (category: Category) => void | Promise<void>
}

interface FormState {
  name: string
  variantLabel: string
  sku: string
  categoryId: string
  price: string
  cost: string
  threshold: string
  initialStock: string
  trackInventory: boolean
  isActive: boolean
  imagePath: string | null
  thumbPath: string | null
}

function centavosToInput(centavos: number): string {
  return (centavos / 100).toFixed(2)
}

function initialState(product: Product | null, categories: Category[]): FormState {
  const defaultCategory =
    categories.find((c) => c.id === UNCATEGORIZED_CATEGORY_ID)?.id ?? categories[0]?.id ?? ''
  if (product) {
    return {
      name: product.groupName ?? product.name,
      variantLabel: product.variantLabel ?? '',
      sku: product.sku,
      categoryId: product.categoryId,
      price: centavosToInput(product.priceCentavos),
      cost: centavosToInput(product.costCentavos),
      threshold: String(product.lowStockThreshold),
      initialStock: '0',
      trackInventory: product.trackInventory,
      isActive: product.isActive,
      imagePath: product.imagePath,
      thumbPath: product.thumbPath,
    }
  }
  return {
    name: '',
    variantLabel: '',
    sku: '',
    categoryId: defaultCategory,
    price: '',
    cost: '',
    threshold: '',
    initialStock: '',
    trackInventory: true,
    isActive: true,
    imagePath: null,
    thumbPath: null,
  }
}

export function ProductFormModal({
  open,
  product,
  categories,
  onClose,
  onSaved,
  onCategoryCreated,
}: ProductFormModalProps) {
  const mode = product ? 'edit' : 'create'
  const isVariant = Boolean(product?.groupId)
  const [form, setForm] = useState<FormState>(() => initialState(product, categories))
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [importing, setImporting] = useState(false)

  const [newCategoryOpen, setNewCategoryOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryError, setNewCategoryError] = useState<string | null>(null)
  const [creatingCategory, setCreatingCategory] = useState(false)

  useEffect(() => {
    if (!open) return
    setForm(initialState(product, categories))
    setFieldErrors({})
    setFormError(null)
    setNewCategoryOpen(false)
    setNewCategoryName('')
    setNewCategoryError(null)
    // Reset only when the dialog opens or the target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product?.id])

  const categoryOptions = useMemo(() => {
    const list = [...categories]
    if (product && !list.some((c) => c.id === product.categoryId)) {
      // The current category is archived; offer it disabled so the user knows.
      list.push({
        id: product.categoryId,
        name: `${product.categoryName} (archived)`,
        sortOrder: Number.MAX_SAFE_INTEGER,
        isActive: false,
        productCount: 0,
        activeProductCount: 0,
        createdAt: '',
        updatedAt: '',
      })
    }
    return list
  }, [categories, product])

  const currentCategoryArchived =
    product !== null && !categories.some((c) => c.id === form.categoryId)

  function update<K extends keyof FormState>(key: K, value: FormState[K]): void {
    setForm((previous) => ({ ...previous, [key]: value }))
    setFieldErrors((previous) => {
      if (!previous[key as string]) return previous
      const next = { ...previous }
      delete next[key as string]
      return next
    })
  }

  async function handleImport(): Promise<void> {
    setImporting(true)
    setFormError(null)
    try {
      const result = await api.pickAndImportImage(product ? { productId: product.id } : undefined)
      if (!result.cancelled) {
        update('imagePath', result.imagePath)
        update('thumbPath', result.thumbPath)
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.fields?.image) {
        setFieldErrors((previous) => ({ ...previous, imagePath: caught.fields!.image! }))
      } else {
        setFormError(caught instanceof ApiError ? caught.message : 'The image could not be imported.')
      }
    } finally {
      setImporting(false)
    }
  }

  function removeImage(): void {
    update('imagePath', null)
    update('thumbPath', null)
  }

  async function handleCreateCategory(): Promise<void> {
    const name = newCategoryName.trim()
    const issue = categoryNameError(name)
    if (issue) {
      setNewCategoryError(issue)
      return
    }
    setCreatingCategory(true)
    setNewCategoryError(null)
    try {
      const category = await api.categoriesCreate({ name })
      await onCategoryCreated(category)
      update('categoryId', category.id)
      setNewCategoryOpen(false)
      setNewCategoryName('')
    } catch (caught) {
      if (caught instanceof ApiError) {
        setNewCategoryError(caught.fields?.name ?? caught.message)
      } else {
        setNewCategoryError('The category could not be created.')
      }
    } finally {
      setCreatingCategory(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (saving) return
    setFormError(null)

    const nextErrors: Record<string, string> = {}

    const priceCentavos = parseMoneyToCentavos(form.price)
    if (priceCentavos === null) nextErrors.priceCentavos = 'Enter a price like 120.00.'

    const costText = form.cost.trim()
    const costCentavos = costText === '' ? 0 : parseMoneyToCentavos(costText)
    if (costCentavos === null) nextErrors.costCentavos = 'Enter a cost like 45.00.'

    let lowStockThreshold: number | undefined
    const thresholdText = form.threshold.trim()
    if (thresholdText !== '') {
      if (!/^\d+$/.test(thresholdText)) {
        nextErrors.lowStockThreshold = 'Enter a whole number.'
      } else {
        lowStockThreshold = Number(thresholdText)
      }
    }

    let initialStock = 0
    if (mode === 'create') {
      const stockText = form.initialStock.trim()
      if (stockText !== '') {
        if (!/^\d+$/.test(stockText)) {
          nextErrors.initialStock = 'Enter a whole number.'
        } else {
          initialStock = Number(stockText)
        }
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      return
    }

    const base = {
      name: form.name,
      sku: form.sku,
      categoryId: form.categoryId,
      priceCentavos: priceCentavos as number,
      costCentavos: costCentavos as number,
      lowStockThreshold,
      trackInventory: form.trackInventory,
      isActive: form.isActive,
      imagePath: form.imagePath,
      thumbPath: form.thumbPath,
    }

    const schema = isVariant
      ? variantUpdateInputSchema
      : mode === 'create'
        ? productCreateInputSchema
        : productUpdateInputSchema
    const payload = isVariant
      ? {
          id: (product as Product).id,
          variantLabel: form.variantLabel,
          sku: base.sku,
          priceCentavos: base.priceCentavos,
          costCentavos: base.costCentavos,
          lowStockThreshold: base.lowStockThreshold,
          trackInventory: base.trackInventory,
          isActive: base.isActive,
          imagePath: base.imagePath,
          thumbPath: base.thumbPath,
        }
      : mode === 'create'
        ? { ...base, initialStock }
        : { ...base, id: (product as Product).id }
    const parsed = schema.safeParse(payload)
    if (!parsed.success) {
      setFieldErrors(collectFieldErrors(parsed.error))
      return
    }

    setSaving(true)
    try {
      const saved = isVariant
        ? await api.variantUpdate(parsed.data as Parameters<typeof api.variantUpdate>[0])
        : mode === 'create'
          ? await api.productsCreate(parsed.data as Parameters<typeof api.productsCreate>[0])
          : await api.productsUpdate(parsed.data as Parameters<typeof api.productsUpdate>[0])
      await onSaved(saved, mode)
    } catch (caught) {
      if (caught instanceof ApiError && caught.fields && Object.keys(caught.fields).length > 0) {
        setFieldErrors(caught.fields)
      } else {
        setFormError(caught instanceof ApiError ? caught.message : 'The product was not saved.')
      }
    } finally {
      setSaving(false)
    }
  }

  const tracked = form.trackInventory

  return (
    <Modal
      open={open}
      title={isVariant ? 'Edit variant' : mode === 'create' ? 'New product' : 'Edit product'}
      description={
        isVariant
          ? 'Update this option’s SKU, price and details. Its group and category come from the group.'
          : mode === 'create'
            ? 'Add a product to the catalog. Fields marked required must be filled in.'
            : 'Update catalog details. Past sales keep their original prices.'
      }
      onClose={onClose}
      dismissable={!saving}
      widthClassName="max-w-3xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button form="product-form" type="submit" loading={saving}>
            {mode === 'create' ? 'Create product' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="product-form" onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        <div className={cn('grid gap-4', isVariant ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
          <TextField
            label={isVariant ? 'Group name' : 'Name'}
            required
            autoFocus={!isVariant}
            disabled={isVariant}
            value={form.name}
            error={fieldErrors.name}
            maxLength={100}
            onChange={(event) => update('name', event.target.value)}
          />
          {isVariant ? (
            <TextField
              label="Option value"
              required
              value={form.variantLabel}
              error={fieldErrors.variantLabel}
              maxLength={40}
              onChange={(event) => update('variantLabel', event.target.value)}
            />
          ) : null}
          <TextField
            label="SKU"
            required
            value={form.sku}
            error={fieldErrors.sku}
            maxLength={40}
            helper="Letters, numbers, dots, underscores or hyphens."
            onChange={(event) => update('sku', event.target.value)}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Select
              label="Category"
              value={form.categoryId}
              disabled={isVariant}
              error={fieldErrors.categoryId}
              onChange={(event) => update('categoryId', event.target.value)}
            >
              <option value="" disabled>
                Select a category
              </option>
              {categoryOptions.map((category) => (
                <option key={category.id} value={category.id} disabled={!category.isActive}>
                  {category.name}
                </option>
              ))}
            </Select>
            {isVariant ? (
              <p className="text-xs text-ink-600">
                Inherited from the group. Edit the group to change the category for all variants.
              </p>
            ) : currentCategoryArchived ? (
              <p className="text-xs text-warning">
                This product's category is archived. Choose another category to save.
              </p>
            ) : null}
            {!isVariant && newCategoryOpen ? (
              <div className="mt-1 flex items-end gap-2">
                <div className="flex-1">
                  <TextField
                    label="New category name"
                    value={newCategoryName}
                    error={newCategoryError ?? undefined}
                    maxLength={60}
                    onChange={(event) => {
                      setNewCategoryName(event.target.value)
                      if (newCategoryError) setNewCategoryError(null)
                    }}
                  />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={creatingCategory}
                  onClick={() => void handleCreateCategory()}
                >
                  Add
                </Button>
              </div>
            ) : !isVariant ? (
              <button
                type="button"
                onClick={() => setNewCategoryOpen(true)}
                className="mt-1 inline-flex w-fit items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800"
              >
                <PlusIcon className="h-3.5 w-3.5" /> New category
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <TextField
              label="Price"
              required
              inputMode="decimal"
              placeholder="0.00"
              value={form.price}
              error={fieldErrors.priceCentavos}
              onChange={(event) => update('price', event.target.value)}
            />
            <TextField
              label="Cost"
              inputMode="decimal"
              placeholder="0.00"
              value={form.cost}
              error={fieldErrors.costCentavos}
              onChange={(event) => update('cost', event.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Low-stock threshold"
            inputMode="numeric"
            placeholder="5"
            value={form.threshold}
            error={fieldErrors.lowStockThreshold}
            helper="Warn when stock is at or below this number."
            onChange={(event) => update('threshold', event.target.value)}
          />
          {mode === 'create' ? (
            <TextField
              label="Initial stock"
              inputMode="numeric"
              placeholder="0"
              value={form.initialStock}
              error={fieldErrors.initialStock}
              disabled={!tracked}
              helper={tracked ? 'Recorded as an INITIAL movement.' : 'Stock is not tracked.'}
              onChange={(event) => update('initialStock', event.target.value)}
            />
          ) : (
            <div className="flex flex-col justify-end gap-1">
              <span className="text-sm font-medium text-ink-900">Stock on hand</span>
              <p className="text-sm text-ink-600">
                {product?.trackInventory
                  ? `${product.stockQty} on hand · adjust in Inventory`
                  : 'Not tracked'}
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-line p-4">
          <Switch
            label="Track inventory"
            description="Tracked products are stock-checked and record movements."
            checked={form.trackInventory}
            onChange={(checked) => update('trackInventory', checked)}
          />
          <div className="h-px bg-line" />
          <Switch
            label="Active"
            description="Inactive products are archived and hidden from Sales."
            checked={form.isActive}
            onChange={(checked) => update('isActive', checked)}
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-ink-900">Image</span>
          <div className="flex items-center gap-4">
            <ProductImage
              imagePath={form.imagePath}
              thumbPath={form.thumbPath}
              name={form.name || 'Product'}
              className="h-20 w-20"
              rounded="lg"
            />
            <div className="flex flex-col gap-2">
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={importing}
                  onClick={() => void handleImport()}
                >
                  {form.imagePath ? 'Replace image' : 'Choose image'}
                </Button>
                {form.imagePath && (
                  <Button variant="ghost" size="sm" onClick={removeImage} disabled={importing}>
                    Remove
                  </Button>
                )}
              </div>
              <p className={cn('text-xs', fieldErrors.imagePath ? 'text-danger' : 'text-ink-600')}>
                {fieldErrors.imagePath ?? 'PNG, JPG or WebP up to 5 MB.'}
              </p>
            </div>
          </div>
        </div>

        <div aria-live="polite" className="min-h-[1.25rem]">
          {formError && (
            <p role="alert" className="text-sm font-medium text-danger">
              {formError}
            </p>
          )}
        </div>
      </form>
    </Modal>
  )
}
