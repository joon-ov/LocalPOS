import { useEffect, useState } from 'react'
import { api, ApiError } from '../../lib/api'
import { UNCATEGORIZED_CATEGORY_ID, categoryNameError } from '@shared/products'
import type { Category } from '@shared/types'
import { toast } from '../../stores/toast.store'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { TextField } from '../../components/ui/TextField'
import { Badge } from '../../components/ui/Badge'
import { Spinner } from '../../components/ui/Spinner'
import {
  ArchiveIcon,
  CheckIcon,
  CloseIcon,
  EditIcon,
  PlusIcon,
  RestoreIcon,
} from '../../components/ui/icons'

export interface CategoriesDialogProps {
  open: boolean
  categories: Category[]
  onClose: () => void
  onChanged: () => void
}

export function CategoriesDialog({ open, categories, onClose, onChanged }: CategoriesDialogProps) {
  const [newName, setNewName] = useState('')
  const [newError, setNewError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [rowError, setRowError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setNewName('')
    setNewError(null)
    setEditingId(null)
    setRowError(null)
    setBusyId(null)
  }, [open])

  async function handleCreate(): Promise<void> {
    const name = newName.trim()
    const issue = categoryNameError(name)
    if (issue) {
      setNewError(issue)
      return
    }
    setCreating(true)
    setNewError(null)
    try {
      await api.categoriesCreate({ name })
      setNewName('')
      onChanged()
      toast.success('Category created')
    } catch (caught) {
      setNewError(caught instanceof ApiError ? (caught.fields?.name ?? caught.message) : 'The category could not be created.')
    } finally {
      setCreating(false)
    }
  }

  function startRename(category: Category): void {
    setEditingId(category.id)
    setEditName(category.name)
    setRowError(null)
  }

  async function saveRename(category: Category): Promise<void> {
    const name = editName.trim()
    const issue = categoryNameError(name)
    if (issue) {
      setRowError(issue)
      return
    }
    if (name === category.name) {
      setEditingId(null)
      return
    }
    setBusyId(category.id)
    setRowError(null)
    try {
      await api.categoriesUpdate({ id: category.id, name })
      setEditingId(null)
      onChanged()
      toast.success('Category renamed')
    } catch (caught) {
      setRowError(caught instanceof ApiError ? (caught.fields?.name ?? caught.message) : 'The category could not be renamed.')
    } finally {
      setBusyId(null)
    }
  }

  async function toggleActive(category: Category): Promise<void> {
    setBusyId(category.id)
    setRowError(null)
    try {
      await api.categoriesSetActive({ id: category.id, active: !category.isActive })
      onChanged()
      toast.success(category.isActive ? 'Category archived' : 'Category restored')
    } catch (caught) {
      setRowError(caught instanceof ApiError ? caught.message : 'That action could not be completed.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Modal
      open={open}
      title="Manage categories"
      description="Categories group products for filters and reports. An in-use category cannot be archived."
      onClose={onClose}
      widthClassName="max-w-2xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <TextField
              label="New category"
              placeholder="e.g. Coffee"
              value={newName}
              error={newError ?? undefined}
              maxLength={60}
              onChange={(event) => {
                setNewName(event.target.value)
                if (newError) setNewError(null)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void handleCreate()
                }
              }}
            />
          </div>
          <Button
            iconLeft={<PlusIcon className="h-4 w-4" />}
            loading={creating}
            onClick={() => void handleCreate()}
          >
            Add
          </Button>
        </div>

        {rowError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {rowError}
          </p>
        )}

        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {categories.map((category) => {
            const isSystem = category.id === UNCATEGORIZED_CATEGORY_ID
            const isEditing = editingId === category.id
            const busy = busyId === category.id
            return (
              <li key={category.id} className="flex items-center gap-3 px-4 py-3">
                {isEditing ? (
                  <>
                    <div className="flex-1">
                      <TextField
                        label="Category name"
                        value={editName}
                        maxLength={60}
                        autoFocus
                        onChange={(event) => setEditName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            void saveRename(category)
                          }
                          if (event.key === 'Escape') setEditingId(null)
                        }}
                      />
                    </div>
                    <Button
                      size="sm"
                      loading={busy}
                      iconLeft={<CheckIcon className="h-4 w-4" />}
                      onClick={() => void saveRename(category)}
                    >
                      Save
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditingId(null)}
                      disabled={busy}
                      aria-label="Cancel rename"
                    >
                      <CloseIcon className="h-4 w-4" />
                    </Button>
                  </>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium text-ink-900">{category.name}</span>
                        {!category.isActive && <Badge tone="neutral">Archived</Badge>}
                        {isSystem && <Badge tone="info">System</Badge>}
                      </div>
                      <p className="mt-0.5 text-xs text-ink-400">
                        {category.activeProductCount} active · {category.productCount} total product
                        {category.productCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startRename(category)}
                        title="Rename category"
                        aria-label={`Rename ${category.name}`}
                        disabled={busy}
                        className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 transition-colors hover:bg-brand-50 hover:text-brand-700 disabled:opacity-50"
                      >
                        <EditIcon className="h-4 w-4" />
                      </button>
                      {!isSystem && (
                        <button
                          type="button"
                          onClick={() => void toggleActive(category)}
                          title={category.isActive ? 'Archive category' : 'Restore category'}
                          aria-label={`${category.isActive ? 'Archive' : 'Restore'} ${category.name}`}
                          disabled={busy}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-ink-600 transition-colors hover:bg-canvas hover:text-brand-700 disabled:opacity-50"
                        >
                          {busy ? (
                            <Spinner className="h-4 w-4" />
                          ) : category.isActive ? (
                            <ArchiveIcon className="h-4 w-4" />
                          ) : (
                            <RestoreIcon className="h-4 w-4" />
                          )}
                        </button>
                      )}
                    </div>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </Modal>
  )
}
