import { randomUUID } from 'node:crypto'
import { AppError } from '../../shared/errors'
import { UNCATEGORIZED_CATEGORY_ID, categoryNameError } from '../../shared/products'
import type { Category } from '../../shared/types'
import type {
  CategoriesListInput,
  CategoryCreateInput,
  CategorySetActiveInput,
  CategoryUpdateInput,
} from '../../shared/schemas'
import type { DatabasePort } from '../db/port'
import { withTransaction } from '../db/transaction'
import type { Actor } from './actor'
import type { AuditService } from './audit.service'

interface CategoryRow {
  id: string
  name: string
  sort_order: number
  is_active: number
  product_count: number
  active_product_count: number
  created_at: string
  updated_at: string
}

function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    sortOrder: Number(row.sort_order),
    isActive: Number(row.is_active) === 1,
    productCount: Number(row.product_count),
    activeProductCount: Number(row.active_product_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const SELECT_CATEGORY = `
  SELECT c.id, c.name, c.sort_order, c.is_active, c.created_at, c.updated_at,
         (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count,
         (SELECT COUNT(*) FROM products p
            WHERE p.category_id = c.id AND p.is_active = 1) AS active_product_count
    FROM categories c`

/**
 * Category CRUD and archive rules (FR-PROD-12, feature 04 §5.4).
 * `Uncategorized` is a seeded system row and can never be archived.
 */
export class CategoryService {
  constructor(
    private readonly db: DatabasePort,
    private readonly audit: AuditService,
  ) {}

  list(input: CategoriesListInput = {}): Category[] {
    const includeArchived = input.includeArchived === true
    const rows = this.db
      .prepare(
        `${SELECT_CATEGORY}
          WHERE (? = 1 OR c.is_active = 1)
          ORDER BY c.sort_order ASC, c.name COLLATE NOCASE ASC`,
      )
      .all<CategoryRow>(includeArchived ? 1 : 0)
    return rows.map(toCategory)
  }

  get(id: string): Category {
    const row = this.findById(id)
    if (!row) throw new AppError('NOT_FOUND', 'That category could not be found.')
    return toCategory(row)
  }

  create(input: CategoryCreateInput, actor: Actor): Category {
    const name = input.name.trim()
    const nameIssue = categoryNameError(name)
    if (nameIssue) throw new AppError('VALIDATION_ERROR', nameIssue, { name: nameIssue })

    const id = randomUUID()
    const timestamp = new Date().toISOString()

    withTransaction(this.db, () => {
      this.assertNameFree(name)
      // New categories sort ahead of the seeded Uncategorized bucket (999).
      const next = this.db
        .prepare(
          'SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM categories WHERE id <> ?',
        )
        .get<{ next: number }>(UNCATEGORIZED_CATEGORY_ID)
      this.db
        .prepare(
          `INSERT INTO categories (id, name, sort_order, is_active, created_at, updated_at)
           VALUES (?, ?, ?, 1, ?, ?)`,
        )
        .run(id, name, Number(next?.next ?? 1), timestamp, timestamp)
      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'CATEGORY_CREATED',
        entity: 'category',
        entityId: id,
        details: { name },
        createdAt: timestamp,
      })
    })

    return this.get(id)
  }

  update(input: CategoryUpdateInput, actor: Actor): Category {
    const existing = this.findById(input.id)
    if (!existing) throw new AppError('NOT_FOUND', 'That category could not be found.')

    const name = input.name.trim()
    const nameIssue = categoryNameError(name)
    if (nameIssue) throw new AppError('VALIDATION_ERROR', nameIssue, { name: nameIssue })

    const timestamp = new Date().toISOString()
    withTransaction(this.db, () => {
      this.assertNameFree(name, input.id)
      this.db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, input.id)
      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'CATEGORY_RENAMED',
        entity: 'category',
        entityId: input.id,
        details: { before: { name: existing.name }, after: { name } },
        createdAt: timestamp,
      })
    })

    return this.get(input.id)
  }

  setActive(input: CategorySetActiveInput, actor: Actor): Category {
    const existing = this.findById(input.id)
    if (!existing) throw new AppError('NOT_FOUND', 'That category could not be found.')
    if (Boolean(existing.is_active) === input.active) return toCategory(existing)

    if (!input.active) {
      if (existing.id === UNCATEGORIZED_CATEGORY_ID) {
        throw new AppError('CONFLICT', 'Uncategorized cannot be archived.')
      }
      const activeCount = Number(existing.active_product_count)
      if (activeCount > 0) {
        throw new AppError(
          'CONFLICT',
          `This category has ${activeCount} active product${activeCount === 1 ? '' : 's'}. Move or archive ${activeCount === 1 ? 'it' : 'them'} first.`,
        )
      }
    }

    const timestamp = new Date().toISOString()
    withTransaction(this.db, () => {
      this.db
        .prepare('UPDATE categories SET is_active = ? WHERE id = ?')
        .run(input.active ? 1 : 0, input.id)
      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: input.active ? 'CATEGORY_RESTORED' : 'CATEGORY_ARCHIVED',
        entity: 'category',
        entityId: input.id,
        details: { name: existing.name },
        createdAt: timestamp,
      })
    })

    return this.get(input.id)
  }

  private assertNameFree(name: string, excludeId?: string): void {
    const row = this.db
      .prepare('SELECT id, name FROM categories WHERE name = ?')
      .get<{ id: string; name: string }>(name)
    if (row && row.id !== excludeId) {
      const message = `A category named ${row.name} already exists.`
      throw new AppError('CONFLICT', message, { name: message })
    }
  }

  private findById(id: string): CategoryRow | undefined {
    return this.db.prepare(`${SELECT_CATEGORY} WHERE c.id = ?`).get<CategoryRow>(id)
  }
}
