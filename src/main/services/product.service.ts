import { randomUUID } from 'node:crypto'
import { SETTING_KEYS } from '../../shared/constants'
import { AppError } from '../../shared/errors'
import {
  LOW_STOCK_THRESHOLD_DEFAULT,
  computeStockState,
  normalizeSku,
  productNameError,
  skuError,
} from '../../shared/products'
import type { Product } from '../../shared/types'
import type {
  ProductCreateInput,
  ProductIdInput,
  ProductSetActiveInput,
  ProductUpdateInput,
  ProductsListInput,
} from '../../shared/schemas'
import type { DatabasePort } from '../db/port'
import { withTransaction } from '../db/transaction'
import type { Actor } from './actor'
import type { AuditService } from './audit.service'
import type { ImageService } from './image.service'
import type { SettingsService } from './settings.service'

interface ProductRow {
  id: string
  sku: string
  name: string
  category_id: string
  category_name: string
  category_active: number
  price_centavos: number
  cost_centavos: number
  image_path: string | null
  thumb_path: string | null
  track_inventory: number
  stock_qty: number
  low_stock_threshold: number
  is_active: number
  created_at: string
  updated_at: string
  group_id: string | null
  group_name: string | null
  variant_label: string | null
  variant_position: number
}

const SELECT_PRODUCT = `
  SELECT p.id, p.sku, p.name, p.category_id, c.name AS category_name,
         c.is_active AS category_active,
         p.price_centavos, p.cost_centavos, p.image_path, p.thumb_path,
         p.track_inventory, p.stock_qty, p.low_stock_threshold, p.is_active,
         p.created_at, p.updated_at,
         p.group_id, g.name AS group_name, p.variant_label, p.variant_position
    FROM products p
    JOIN categories c ON c.id = p.category_id
    LEFT JOIN product_groups g ON g.id = p.group_id`

function toProduct(row: ProductRow): Product {
  const tracked = Number(row.track_inventory) === 1
  const stockQty = Number(row.stock_qty)
  const threshold = Number(row.low_stock_threshold)
  return {
    id: row.id,
    name: row.name,
    sku: row.sku,
    categoryId: row.category_id,
    categoryName: row.category_name,
    priceCentavos: Number(row.price_centavos),
    costCentavos: Number(row.cost_centavos),
    imagePath: row.image_path,
    thumbPath: row.thumb_path,
    trackInventory: tracked,
    stockQty,
    lowStockThreshold: threshold,
    isActive: Number(row.is_active) === 1,
    stockState: computeStockState(tracked, stockQty, threshold),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    groupId: row.group_id,
    groupName: row.group_name,
    variantLabel: row.variant_label,
    variantPosition: Number(row.variant_position),
  }
}

function validationError(message: string, field: string): AppError {
  return new AppError('VALIDATION_ERROR', message, { [field]: message })
}

/**
 * Product catalog rules (feature 04): CRUD, archive/restore, delete-if-unused,
 * initial-stock movement and SKU uniqueness.
 */
export class ProductService {
  constructor(
    private readonly db: DatabasePort,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly images: ImageService,
  ) {}

  list(input: ProductsListInput = {}): Product[] {
    const clauses: string[] = []
    const params: (string | number)[] = []

    if (input.includeArchived !== true) {
      clauses.push('p.is_active = ?')
      params.push(input.active === false ? 0 : 1)
    }
    if (input.categoryId) {
      clauses.push('p.category_id = ?')
      params.push(input.categoryId)
    }
    const query = input.query?.trim()
    if (query) {
      clauses.push('(instr(lower(p.name), lower(?)) > 0 OR instr(lower(p.sku), lower(?)) > 0)')
      params.push(query, query)
    }
    if (input.lowStockOnly) {
      clauses.push('p.track_inventory = 1 AND p.stock_qty <= p.low_stock_threshold')
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const rows = this.db
      .prepare(
        `${SELECT_PRODUCT}
          ${where}
          ORDER BY p.updated_at DESC, p.name COLLATE NOCASE ASC`,
      )
      .all<ProductRow>(...params)
    return rows.map(toProduct)
  }

  get(input: ProductIdInput): Product {
    const row = this.findById(input.id)
    if (!row) throw new AppError('NOT_FOUND', 'That product could not be found.')
    return toProduct(row)
  }

  create(input: ProductCreateInput, actor: Actor): Product {
    const name = input.name.trim()
    const sku = normalizeSku(input.sku)
    this.assertName(name)
    this.assertSku(sku)
    this.assertCategoryActive(input.categoryId)

    const existing = this.findSkuOwner(sku)
    if (existing) {
      const message = `SKU ${sku} is already used by ${existing.name}.`
      throw new AppError('CONFLICT', message, { sku: message })
    }

    this.images.assertReferenceExists(input.imagePath, input.thumbPath)

    const tracked = input.trackInventory
    const initialStock = tracked ? input.initialStock : 0
    const threshold =
      input.lowStockThreshold ??
      this.settings.getInt(SETTING_KEYS.lowStockThresholdDefault, LOW_STOCK_THRESHOLD_DEFAULT)
    const id = randomUUID()
    const timestamp = new Date().toISOString()

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO products
             (id, sku, name, category_id, price_centavos, cost_centavos, image_path, thumb_path,
              track_inventory, stock_qty, low_stock_threshold, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          sku,
          name,
          input.categoryId,
          input.priceCentavos,
          input.costCentavos,
          input.imagePath ?? null,
          input.thumbPath ?? null,
          tracked ? 1 : 0,
          initialStock,
          threshold,
          input.isActive ? 1 : 0,
          timestamp,
          timestamp,
        )

      if (initialStock > 0) {
        this.db
          .prepare(
            `INSERT INTO inventory_movements
               (id, product_id, type, quantity_delta, stock_before, stock_after,
                reason, reference_type, reference_id, user_id, created_at)
             VALUES (?, ?, 'INITIAL', ?, 0, ?, 'Initial stock', NULL, NULL, ?, ?)`,
          )
          .run(randomUUID(), id, initialStock, initialStock, actor.id, timestamp)
      }

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'PRODUCT_CREATED',
        entity: 'product',
        entityId: id,
        details: {
          sku,
          name,
          categoryId: input.categoryId,
          priceCentavos: input.priceCentavos,
          costCentavos: input.costCentavos,
          trackInventory: tracked,
          initialStock,
          lowStockThreshold: threshold,
          isActive: input.isActive,
        },
        createdAt: timestamp,
      })
    })

    return this.get({ id })
  }

  update(input: ProductUpdateInput, actor: Actor): Product {
    const existing = this.findById(input.id)
    if (!existing) throw new AppError('NOT_FOUND', 'That product could not be found.')
    if (existing.group_id) {
      throw validationError('Edit variants through their product group.', 'id')
    }

    const name = input.name.trim()
    const sku = normalizeSku(input.sku)
    this.assertName(name)
    this.assertSku(sku)
    this.assertCategoryActive(input.categoryId)

    const owner = this.findSkuOwner(sku)
    if (owner && owner.id !== input.id) {
      const message = `SKU ${sku} is already used by ${owner.name}.`
      throw new AppError('CONFLICT', message, { sku: message })
    }

    const nextImage = input.imagePath === undefined ? existing.image_path : input.imagePath
    const nextThumb = input.thumbPath === undefined ? existing.thumb_path : input.thumbPath
    this.images.assertReferenceExists(nextImage, nextThumb)

    const wasActive = Number(existing.is_active) === 1
    const willBeActive = input.isActive
    const threshold = input.lowStockThreshold ?? Number(existing.low_stock_threshold)
    const timestamp = new Date().toISOString()

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE products
              SET sku = ?, name = ?, category_id = ?, price_centavos = ?, cost_centavos = ?,
                  image_path = ?, thumb_path = ?, track_inventory = ?, low_stock_threshold = ?,
                  is_active = ?
            WHERE id = ?`,
        )
        .run(
          sku,
          name,
          input.categoryId,
          input.priceCentavos,
          input.costCentavos,
          nextImage,
          nextThumb,
          input.trackInventory ? 1 : 0,
          threshold,
          willBeActive ? 1 : 0,
          input.id,
        )

      const action = wasActive === willBeActive
        ? 'PRODUCT_UPDATED'
        : willBeActive
          ? 'PRODUCT_RESTORED'
          : 'PRODUCT_ARCHIVED'

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action,
        entity: 'product',
        entityId: input.id,
        details: {
          before: {
            sku: existing.sku,
            name: existing.name,
            categoryId: existing.category_id,
            priceCentavos: Number(existing.price_centavos),
            costCentavos: Number(existing.cost_centavos),
            trackInventory: Number(existing.track_inventory) === 1,
            lowStockThreshold: Number(existing.low_stock_threshold),
            isActive: wasActive,
            imagePath: existing.image_path,
          },
          after: {
            sku,
            name,
            categoryId: input.categoryId,
            priceCentavos: input.priceCentavos,
            costCentavos: input.costCentavos,
            trackInventory: input.trackInventory,
            lowStockThreshold: threshold,
            isActive: willBeActive,
            imagePath: nextImage,
          },
        },
        createdAt: timestamp,
      })
    })

    if (
      (existing.image_path && existing.image_path !== nextImage) ||
      (existing.thumb_path && existing.thumb_path !== nextThumb)
    ) {
      this.images.deleteFiles(existing.image_path, existing.thumb_path)
    }

    return this.get({ id: input.id })
  }

  setActive(input: ProductSetActiveInput, actor: Actor): Product {
    const existing = this.findById(input.id)
    if (!existing) throw new AppError('NOT_FOUND', 'That product could not be found.')
    if ((Number(existing.is_active) === 1) === input.active) return toProduct(existing)

    if (input.active) {
      this.assertCategoryActive(existing.category_id)
      if (existing.group_id) {
        const group = this.db
          .prepare('SELECT is_active FROM product_groups WHERE id = ?')
          .get<{ is_active: number }>(existing.group_id)
        if (!group || Number(group.is_active) !== 1) {
          throw new AppError('CONFLICT', 'Restore the product group first.')
        }
      }
    }

    const timestamp = new Date().toISOString()
    withTransaction(this.db, () => {
      this.db
        .prepare('UPDATE products SET is_active = ? WHERE id = ?')
        .run(input.active ? 1 : 0, input.id)
      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: input.active ? 'PRODUCT_RESTORED' : 'PRODUCT_ARCHIVED',
        entity: 'product',
        entityId: input.id,
        details: { sku: existing.sku, name: existing.name },
        createdAt: timestamp,
      })
    })

    return this.get({ id: input.id })
  }

  delete(input: ProductIdInput, actor: Actor): { ok: true } {
    const existing = this.findById(input.id)
    if (!existing) throw new AppError('NOT_FOUND', 'That product could not be found.')
    if (Number(existing.is_active) === 1) {
      throw new AppError('CONFLICT', 'Archive this product before deleting it.')
    }

    const sales = this.db
      .prepare('SELECT COUNT(*) AS total FROM sale_items WHERE product_id = ?')
      .get<{ total: number }>(input.id)
    const movements = this.db
      .prepare('SELECT COUNT(*) AS total FROM inventory_movements WHERE product_id = ?')
      .get<{ total: number }>(input.id)
    if (Number(sales?.total ?? 0) > 0 || Number(movements?.total ?? 0) > 0) {
      throw new AppError(
        'CONFLICT',
        'This product appears in sales or stock history. Archive it instead.',
      )
    }

    const timestamp = new Date().toISOString()
    withTransaction(this.db, () => {
      this.db.prepare('DELETE FROM products WHERE id = ?').run(input.id)
      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'PRODUCT_DELETED',
        entity: 'product',
        entityId: input.id,
        details: {
          sku: existing.sku,
          name: existing.name,
          categoryId: existing.category_id,
        },
        createdAt: timestamp,
      })
    })

    this.images.deleteFiles(existing.image_path, existing.thumb_path)
    return { ok: true }
  }

  private assertName(name: string): void {
    const issue = productNameError(name)
    if (issue) throw validationError(issue, 'name')
  }

  private assertSku(sku: string): void {
    const issue = skuError(sku)
    if (issue) throw validationError(issue, 'sku')
  }

  private assertCategoryActive(categoryId: string): void {
    const row = this.db
      .prepare('SELECT id, is_active FROM categories WHERE id = ?')
      .get<{ id: string; is_active: number }>(categoryId)
    if (!row) throw validationError('Choose a category.', 'categoryId')
    if (Number(row.is_active) !== 1) {
      throw validationError('Choose an active category.', 'categoryId')
    }
  }

  private findSkuOwner(sku: string): { id: string; name: string } | undefined {
    return this.db
      .prepare('SELECT id, name FROM products WHERE sku = ?')
      .get<{ id: string; name: string }>(sku)
  }

  private findById(id: string): ProductRow | undefined {
    return this.db.prepare(`${SELECT_PRODUCT} WHERE p.id = ?`).get<ProductRow>(id)
  }
}
