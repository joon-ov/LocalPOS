import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../../lib/api'
import { collectFieldErrors } from '../../lib/validation'
import { cn } from '../../lib/cn'
import { formatCentavos, parseMoneyToCentavos } from '@shared/money'
import { UNCATEGORIZED_CATEGORY_ID, categoryNameError } from '@shared/products'
import { MAX_VARIANTS_PER_GROUP } from '@shared/variants'
import {
  groupCreateInputSchema,
  groupUpdateInputSchema,
  variantCreateInputSchema,
} from '@shared/schemas'
import type { Category, Product, ProductGroup } from '@shared/types'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { Select } from '../../components/ui/Select'
import { Switch } from '../../components/ui/Switch'
import { Badge } from '../../components/ui/Badge'
import { ProductImage } from '../../components/ProductImage'
import {
  ArchiveIcon,
  EditIcon,
  PlusIcon,
  RestoreIcon,
  TrashIcon,
} from '../../components/ui/icons'

const PLACEHOLDER_GROUP_ID = '00000000-0000-0000-0000-000000000000'

export interface GroupFormModalProps {
  open: boolean
  group: ProductGroup | null
  categories: Category[]
  canDelete: boolean
  onClose: () => void
  onSaved: (group: ProductGroup, mode: 'create' | 'edit') => void | Promise<void>
  onEditVariant: (product: Product) => Promise<void> | void
  onCategoryCreated: (category: Category) => void | Promise<void>
}

interface VariantDraft {
  key: string
  variantLabel: string
  sku: string
  price: string
  cost: string
  threshold: string
  initialStock: string
  trackInventory: boolean
  isActive: boolean
  imagePath: string | null
  thumbPath: string | null
}

let draftKey = 0

function emptyDraft(): VariantDraft {
  draftKey += 1
  return {
    key: `draft-${draftKey}`,
    variantLabel: '',
    sku: '',
    price: '',
    cost: '',
    threshold: '',
    initialStock: '0',
    trackInventory: true,
    isActive: true,
    imagePath: null,
    thumbPath: null,
  }
}

function mapApiErrors(caught: unknown, formFallback: string): {
  fields: Record<string, string>
  formError: string | null
} {
  if (caught instanceof ApiError) {
    return { fields: caught.fields ?? {}, formError: caught.fields ? null : caught.message }
  }
  return { fields: {}, formError: formFallback }
}

/** Converts string form fields to validated integer-centavos variant input. */
function parseDraft(
  draft: VariantDraft,
  groupId: string,
): { data?: Parameters<typeof api.variantCreate>[0]; errors: Record<string, string> } {
  const errors: Record<string, string> = {}
  const priceCentavos = parseMoneyToCentavos(draft.price)
  if (priceCentavos === null) errors.priceCentavos = 'Enter a price like 120.00.'
  const costText = draft.cost.trim()
  const costCentavos = costText === '' ? 0 : parseMoneyToCentavos(costText)
  if (costCentavos === null) errors.costCentavos = 'Enter a cost like 45.00.'
  let lowStockThreshold: number | undefined
  if (draft.threshold.trim() !== '') {
    if (!/^\d+$/.test(draft.threshold.trim())) errors.lowStockThreshold = 'Enter a whole number.'
    else lowStockThreshold = Number(draft.threshold.trim())
  }
  let initialStock = 0
  if (/^\d+$/.test(draft.initialStock.trim())) initialStock = Number(draft.initialStock.trim())
  else errors.initialStock = 'Enter a whole number.'

  if (Object.keys(errors).length > 0) return { errors }

  const parsed = variantCreateInputSchema.safeParse({
    groupId,
    variantLabel: draft.variantLabel,
    sku: draft.sku,
    priceCentavos,
    costCentavos,
    lowStockThreshold,
    initialStock,
    trackInventory: draft.trackInventory,
    isActive: draft.isActive,
    imagePath: draft.imagePath,
    thumbPath: draft.thumbPath,
  })
  if (!parsed.success) return { errors: collectFieldErrors(parsed.error) }
  return { data: parsed.data, errors: {} }
}

interface DraftRowsProps {
  drafts: VariantDraft[]
  fieldErrors: Record<string, string>
  prefix?: string
  onChange: (key: string, patch: Partial<VariantDraft>) => void
  onRemove?: (key: string) => void
  onPickImage: (key: string) => void
  importingKey: string | null
}

function DraftRows({
  drafts,
  fieldErrors,
  prefix = '',
  onChange,
  onRemove,
  onPickImage,
  importingKey,
}: DraftRowsProps) {
  const error = (index: number, field: string): string | undefined =>
    fieldErrors[`${prefix}${index}.${field}`]

  return (
    <div className="flex flex-col gap-3">
      {drafts.map((draft, index) => (
        <div
          key={draft.key}
          className="flex flex-col gap-3 rounded-lg border border-line bg-canvas/40 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-600">
              Option {index + 1}
            </span>
            {onRemove && drafts.length > 2 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onRemove(draft.key)}
                aria-label={`Remove option ${index + 1}`}
              >
                Remove
              </Button>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField
              label="Option value"
              required
              value={draft.variantLabel}
              error={error(index, 'variantLabel')}
              maxLength={40}
              placeholder="Small"
              onChange={(event) => onChange(draft.key, { variantLabel: event.target.value })}
            />
            <TextField
              label="SKU"
              required
              value={draft.sku}
              error={error(index, 'sku')}
              maxLength={40}
              placeholder="COF-SM"
              onChange={(event) => onChange(draft.key, { sku: event.target.value })}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Price"
                required
                inputMode="decimal"
                placeholder="100.00"
                value={draft.price}
                error={error(index, 'priceCentavos')}
                onChange={(event) => onChange(draft.key, { price: event.target.value })}
              />
              <TextField
                label="Cost"
                inputMode="decimal"
                placeholder="35.00"
                value={draft.cost}
                error={error(index, 'costCentavos')}
                onChange={(event) => onChange(draft.key, { cost: event.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <TextField
              label="Initial stock"
              inputMode="numeric"
              value={draft.initialStock}
              error={error(index, 'initialStock')}
              disabled={!draft.trackInventory}
              onChange={(event) => onChange(draft.key, { initialStock: event.target.value })}
            />
            <TextField
              label="Low-stock threshold"
              inputMode="numeric"
              value={draft.threshold}
              error={error(index, 'lowStockThreshold')}
              onChange={(event) => onChange(draft.key, { threshold: event.target.value })}
            />
            <div className="flex items-end gap-2">
              <ProductImage
                imagePath={draft.imagePath}
                thumbPath={draft.thumbPath}
                name={draft.variantLabel || `Option ${index + 1}`}
                className="h-10 w-10 shrink-0"
              />
              <Button
                variant="secondary"
                size="sm"
                loading={importingKey === draft.key}
                onClick={() => onPickImage(draft.key)}
              >
                {draft.imagePath ? 'Replace image' : 'Override image'}
              </Button>
              {draft.imagePath ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onChange(draft.key, { imagePath: null, thumbPath: null })}
                >
                  Remove
                </Button>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-6">
            <Switch
              label="Track inventory"
              checked={draft.trackInventory}
              onChange={(checked) => onChange(draft.key, { trackInventory: checked })}
            />
            <Switch
              label="Active"
              checked={draft.isActive}
              onChange={(checked) => onChange(draft.key, { isActive: checked })}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

export function GroupFormModal({
  open,
  group,
  categories,
  canDelete,
  onClose,
  onSaved,
  onEditVariant,
  onCategoryCreated,
}: GroupFormModalProps) {
  const isEdit = group !== null
  const [name, setName] = useState('')
  const [optionAxis, setOptionAxis] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [imagePath, setImagePath] = useState<string | null>(null)
  const [thumbPath, setThumbPath] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<VariantDraft[]>([emptyDraft(), emptyDraft()])
  const [addingVariant, setAddingVariant] = useState(false)
  const [newVariant, setNewVariant] = useState<VariantDraft>(emptyDraft())

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [importingKey, setImportingKey] = useState<string | null>(null)
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [newCategoryError, setNewCategoryError] = useState<string | null>(null)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [actingVariantId, setActingVariantId] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const defaultCategory =
      categories.find((c) => c.id === UNCATEGORIZED_CATEGORY_ID)?.id ?? categories[0]?.id ?? ''
    setName(group?.name ?? '')
    setOptionAxis(group?.optionAxis ?? '')
    setCategoryId(group?.categoryId ?? defaultCategory)
    setImagePath(group?.imagePath ?? null)
    setThumbPath(group?.thumbPath ?? null)
    setDrafts([emptyDraft(), emptyDraft()])
    setAddingVariant(false)
    setNewVariant(emptyDraft())
    setFieldErrors({})
    setFormError(null)
    setNewCategoryOpen(false)
    setNewCategoryName('')
    setNewCategoryError(null)
    // Reset only when the dialog opens or the target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, group?.id])

  const activeCategories = useMemo(() => categories.filter((c) => c.isActive), [categories])

  function clearError(key: string): void {
    setFieldErrors((previous) => {
      if (!previous[key]) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
  }

  function updateDraft(key: string, patch: Partial<VariantDraft>): void {
    setDrafts((previous) => previous.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  }

  function updateNewVariant(patch: Partial<VariantDraft>): void {
    setNewVariant((previous) => ({ ...previous, ...patch }))
  }

  async function pickImage(target: 'group' | 'draft', key?: string): Promise<void> {
    setImportingKey(target === 'group' ? 'group' : (key ?? ''))
    setFormError(null)
    try {
      const result = await api.pickAndImportImage()
      if (result.cancelled) return
      if (target === 'group') {
        setImagePath(result.imagePath)
        setThumbPath(result.thumbPath)
      } else if (key) {
        updateDraft(key, { imagePath: result.imagePath, thumbPath: result.thumbPath })
      }
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : 'The image could not be imported.')
    } finally {
      setImportingKey(null)
    }
  }

  async function handleCreateCategory(): Promise<void> {
    const issue = categoryNameError(newCategoryName.trim())
    if (issue) {
      setNewCategoryError(issue)
      return
    }
    setCreatingCategory(true)
    setNewCategoryError(null)
    try {
      const category = await api.categoriesCreate({ name: newCategoryName.trim() })
      await onCategoryCreated(category)
      setCategoryId(category.id)
      setNewCategoryOpen(false)
      setNewCategoryName('')
      clearError('categoryId')
    } catch (caught) {
      setNewCategoryError(caught instanceof ApiError ? caught.message : 'Category not created.')
    } finally {
      setCreatingCategory(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (saving) return
    setFormError(null)
    setFieldErrors({})

    if (isEdit) {
      const parsed = groupUpdateInputSchema.safeParse({
        id: group.id,
        name,
        optionAxis,
        categoryId,
        imagePath,
        thumbPath,
      })
      if (!parsed.success) {
        setFieldErrors(collectFieldErrors(parsed.error))
        return
      }
      setSaving(true)
      try {
        const saved = await api.groupsUpdate(parsed.data)
        await onSaved(saved, 'edit')
      } catch (caught) {
        const mapped = mapApiErrors(caught, 'Product group was not saved.')
        setFieldErrors(mapped.fields)
        setFormError(mapped.formError)
      } finally {
        setSaving(false)
      }
      return
    }

    // Create: validate every variant row, mapping errors onto `variants.<index>.<field>`.
    const parsedDrafts: Parameters<typeof api.groupsCreate>[0]['variants'] = []
    const errors: Record<string, string> = {}
    drafts.forEach((draft, index) => {
      const result = parseDraft(draft, PLACEHOLDER_GROUP_ID)
      for (const [field, message] of Object.entries(result.errors)) {
        errors[`variants.${index}.${field}`] = message
      }
      if (result.data) parsedDrafts.push(result.data)
    })

    const parsed = groupCreateInputSchema.safeParse({
      name,
      optionAxis,
      categoryId,
      imagePath,
      thumbPath,
      variants: parsedDrafts,
    })
    if (!parsed.success) {
      Object.assign(errors, collectFieldErrors(parsed.error))
    }
    if (Object.keys(errors).length > 0 || !parsed.success) {
      setFieldErrors(errors)
      return
    }

    setSaving(true)
    try {
      const saved = await api.groupsCreate(parsed.data)
      await onSaved(saved, 'create')
    } catch (caught) {
      const mapped = mapApiErrors(caught, 'Product group was not saved.')
      setFieldErrors(mapped.fields)
      setFormError(mapped.formError)
    } finally {
      setSaving(false)
    }
  }

  async function handleAddVariant(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!group || saving) return
    setFormError(null)
    const result = parseDraft(newVariant, group.id)
    if (Object.keys(result.errors).length > 0 || !result.data) {
      const errors: Record<string, string> = {}
      for (const [field, message] of Object.entries(result.errors)) {
        errors[`newVariant.${field}`] = message
      }
      setFieldErrors(errors)
      return
    }
    setSaving(true)
    try {
      await api.variantCreate({ ...result.data, groupId: group.id })
      setAddingVariant(false)
      setNewVariant(emptyDraft())
      setFieldErrors({})
      await onSaved(await api.groupsGet({ id: group.id }), 'edit')
    } catch (caught) {
      const mapped = mapApiErrors(caught, 'Variant was not saved.')
      const errors: Record<string, string> = {}
      for (const [field, message] of Object.entries(mapped.fields)) {
        errors[`newVariant.${field}`] = message
      }
      setFieldErrors(errors)
      setFormError(mapped.formError)
    } finally {
      setSaving(false)
    }
  }

  async function handleVariantActive(product: Product, active: boolean): Promise<void> {
    if (!group) return
    setActingVariantId(product.id)
    setFormError(null)
    try {
      if (active) await api.variantRestore({ id: product.id })
      else await api.variantArchive({ id: product.id })
      await onSaved(await api.groupsGet({ id: group.id }), 'edit')
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : 'That action could not be completed.')
    } finally {
      setActingVariantId(null)
    }
  }

  async function handleDeleteVariant(product: Product): Promise<void> {
    if (!group) return
    setActingVariantId(product.id)
    setFormError(null)
    try {
      await api.productsDelete({ id: product.id })
      await onSaved(await api.groupsGet({ id: group.id }), 'edit')
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : 'Variant could not be deleted.')
    } finally {
      setActingVariantId(null)
    }
  }

  return (
    <Modal
      open={open}
      title={isEdit ? `Edit group · ${group.name}` : 'New product group'}
      description={
        isEdit
          ? 'Edit the shared details and manage this group’s sellable options.'
          : 'Create one group with at least two sellable options, each with its own SKU and price.'
      }
      onClose={onClose}
      dismissable={!saving}
      widthClassName="max-w-4xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Close
          </Button>
          <Button form={isEdit ? 'group-form' : 'group-form'} type="submit" loading={saving}>
            {isEdit ? 'Save group' : 'Create group'}
          </Button>
        </>
      }
    >
      <form id="group-form" onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Group name"
            required
            autoFocus
            value={name}
            error={fieldErrors.name}
            maxLength={100}
            placeholder="Iced Latte"
            onChange={(event) => {
              setName(event.target.value)
              clearError('name')
            }}
          />
          <TextField
            label="Option axis"
            required
            value={optionAxis}
            error={fieldErrors.optionAxis}
            maxLength={30}
            helper="What the options vary by, e.g. Size, Color, Flavor."
            placeholder="Size"
            onChange={(event) => {
              setOptionAxis(event.target.value)
              clearError('optionAxis')
            }}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Select
              label="Category"
              value={categoryId}
              error={fieldErrors.categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value)
                clearError('categoryId')
              }}
            >
              <option value="" disabled>
                Select a category
              </option>
              {activeCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
            {newCategoryOpen ? (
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
            ) : (
              <button
                type="button"
                onClick={() => setNewCategoryOpen(true)}
                className="mt-1 inline-flex w-fit items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800"
              >
                <PlusIcon className="h-3.5 w-3.5" /> New category
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-ink-900">Default group image</span>
            <div className="flex items-center gap-3">
              <ProductImage
                imagePath={imagePath}
                thumbPath={thumbPath}
                name={name || 'Group'}
                className="h-16 w-16 shrink-0"
                rounded="lg"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={importingKey === 'group'}
                  onClick={() => void pickImage('group')}
                >
                  {imagePath ? 'Replace image' : 'Choose image'}
                </Button>
                {imagePath ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setImagePath(null)
                      setThumbPath(null)
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
            </div>
            <p className="text-xs text-ink-600">
              Inherited by variants that do not have an image override.
            </p>
          </div>
        </div>

        {isEdit ? (
          <div className="flex flex-col gap-3 border-t border-line pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink-900">
                Options ({group.variants.length} / {MAX_VARIANTS_PER_GROUP})
              </h3>
              {group.variants.length < MAX_VARIANTS_PER_GROUP ? (
                <Button
                  variant="secondary"
                  size="sm"
                  iconLeft={<PlusIcon className="h-4 w-4" />}
                  onClick={() => {
                    setAddingVariant((previous) => !previous)
                    setNewVariant(emptyDraft())
                    setFieldErrors({})
                  }}
                >
                  Add variant
                </Button>
              ) : null}
            </div>

            {addingVariant ? (
              <form
                onSubmit={handleAddVariant}
                noValidate
                className="flex flex-col gap-3 rounded-lg border border-brand-200 bg-brand-50/40 p-3"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-800">
                  New variant
                </p>
                <DraftRows
                  drafts={[newVariant]}
                  fieldErrors={fieldErrors}
                  prefix="newVariant."
                  onChange={(_key, patch) => updateNewVariant(patch)}
                  onPickImage={(key) => void pickImage('draft', key)}
                  importingKey={importingKey}
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setAddingVariant(false)}>
                    Cancel
                  </Button>
                  <Button size="sm" type="submit" loading={saving}>
                    Add variant
                  </Button>
                </div>
              </form>
            ) : null}

            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[40rem] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-400">
                    <th className="px-3 py-2 font-semibold">Option</th>
                    <th className="px-3 py-2 font-semibold">SKU</th>
                    <th className="px-3 py-2 text-right font-semibold">Price</th>
                    <th className="px-3 py-2 font-semibold">Stock</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                    <th className="px-3 py-2 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {group.variants.map((variant) => (
                    <tr key={variant.id} className="border-b border-line last:border-0">
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <ProductImage
                            imagePath={variant.imagePath}
                            thumbPath={variant.thumbPath}
                            name={variant.name}
                            className="h-8 w-8 shrink-0"
                          />
                          <span className="font-medium text-ink-900">{variant.variantLabel}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-ink-600">{variant.sku}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-ink-900">
                        {formatCentavos(variant.priceCentavos)}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-ink-600">
                        {variant.trackInventory ? `${variant.stockQty} on hand` : 'Not tracked'}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={variant.isActive ? 'success' : 'neutral'}>
                          {variant.isActive ? 'Active' : 'Archived'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Edit variant"
                            aria-label={`Edit ${variant.name}`}
                            disabled={actingVariantId === variant.id}
                            onClick={() => void onEditVariant(variant)}
                            className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 hover:bg-brand-50 hover:text-brand-700"
                          >
                            <EditIcon className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title={variant.isActive ? 'Archive variant' : 'Restore variant'}
                            aria-label={`${variant.isActive ? 'Archive' : 'Restore'} ${variant.name}`}
                            disabled={actingVariantId === variant.id}
                            onClick={() => void handleVariantActive(variant, !variant.isActive)}
                            className={cn(
                              'flex h-8 w-8 items-center justify-center rounded-md text-ink-600',
                              variant.isActive
                                ? 'hover:bg-warning/10 hover:text-warning'
                                : 'hover:bg-success/10 hover:text-success',
                            )}
                          >
                            {variant.isActive ? (
                              <ArchiveIcon className="h-4 w-4" />
                            ) : (
                              <RestoreIcon className="h-4 w-4" />
                            )}
                          </button>
                          {canDelete && !variant.isActive ? (
                            <button
                              type="button"
                              title="Delete variant"
                              aria-label={`Delete ${variant.name}`}
                              disabled={actingVariantId === variant.id}
                              onClick={() => void handleDeleteVariant(variant)}
                              className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 hover:bg-danger/10 hover:text-danger"
                            >
                              <TrashIcon className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3 border-t border-line pt-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink-900">
                Variants ({drafts.length} / {MAX_VARIANTS_PER_GROUP})
              </h3>
              {drafts.length < MAX_VARIANTS_PER_GROUP ? (
                <Button
                  variant="secondary"
                  size="sm"
                  iconLeft={<PlusIcon className="h-4 w-4" />}
                  onClick={() => setDrafts((previous) => [...previous, emptyDraft()])}
                >
                  Add variant
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-ink-600">
              Add at least two options. Every option needs a unique SKU and its own price.
            </p>
            <DraftRows
              drafts={drafts}
              fieldErrors={fieldErrors}
              prefix="variants."
              onChange={updateDraft}
              onRemove={(key) => setDrafts((previous) => previous.filter((d) => d.key !== key))}
              onPickImage={(key) => void pickImage('draft', key)}
              importingKey={importingKey}
            />
          </div>
        )}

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
