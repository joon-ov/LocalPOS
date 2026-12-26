import { randomUUID } from 'node:crypto'
import { AppError } from '../../shared/errors'
import { SETTING_KEYS } from '../../shared/constants'
import { LOW_STOCK_THRESHOLD_DEFAULT, normalizeSku } from '../../shared/products'
import {
  MAX_VARIANTS_PER_GROUP,
  variantDisplayName,
} from '../../shared/variants'
import type { Product, ProductGroup } from '../../shared/types'
import type {
  GroupCreateInput,
  GroupIdInput,
  GroupUpdateInput,
  GroupsListInput,
  ProductSetActiveInput,
  VariantCreateInput,
  VariantUpdateInput,
} from '../../shared/schemas'
import type { DatabasePort } from '../db/port'
import { withTransaction } from '../db/transaction'
import type { Actor } from './actor'
import type { AuditService } from './audit.service'
import type { ImageService } from './image.service'
import type { SettingsService } from './settings.service'
import type { ProductService } from './product.service'

interface GroupRow {
  id: string
  name: string
  option_axis: string
  category_id: string
  category_name: string
  image_path: string | null
  thumb_path: string | null
  is_active: number
  created_at: string
  updated_at: string
}

interface VariantRow {
  id: string
  sku: string
  name: string
  group_id: string
  variant_label: string
  variant_position: number
  category_id: string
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
}

const SELECT_GROUP = `
  SELECT g.id, g.name, g.option_axis, g.category_id, c.name AS category_name,
         g.image_path, g.thumb_path, g.is_active, g.created_at, g.updated_at
    FROM product_groups g
    JOIN categories c ON c.id = g.category_id`

function toGroup(row: GroupRow, variants: Product[]): ProductGroup {
  return {
    id: row.id,
    name: row.name,
    optionAxis: row.option_axis,
    categoryId: row.category_id,
    categoryName: row.category_name,
    imagePath: row.image_path,
    thumbPath: row.thumb_path,
    isActive: Number(row.is_active) === 1,
    variants,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function validationError(message: string, field: string): AppError {
  return new AppError('VALIDATION_ERROR', message, { [field]: message })
}

/**
 * Product groups and their sellable variants (feature 13, ADR-015).
 * Every variant is a `products` row with its own SKU, price and independent
 * stock/ledger; group operations are atomic and fully audited.
 */
export class ProductGroupService {
  constructor(
    private readonly db: DatabasePort,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly images: ImageService,
    private readonly products: ProductService,
  ) {}

  list(input: GroupsListInput = {}): ProductGroup[] {
    const clauses: string[] = []
    const params: (string | number)[] = []
    if (input.includeArchived !== true) {
      clauses.push('g.is_active = ?')
      params.push(input.active === false ? 0 : 1)
    }
    if (input.categoryId) {
      clauses.push('g.category_id = ?')
      params.push(input.categoryId)
    }
    const query = input.query?.trim()
    if (query) {
      clauses.push(
        '(instr(lower(g.name), lower(?)) > 0 OR instr(lower(g.option_axis), lower(?)) > 0 OR EXISTS (SELECT 1 FROM products v WHERE v.group_id = g.id AND (instr(lower(v.name), lower(?)) > 0 OR instr(lower(v.sku), lower(?)) > 0)))',
      )
      params.push(query, query, query, query)
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const rows = this.db
      .prepare(`${SELECT_GROUP} ${where} ORDER BY g.updated_at DESC, g.name COLLATE NOCASE ASC`)
      .all<GroupRow>(...params)
    const includeVariants = input.includeArchived === true ? { includeArchived: true } : {}
    return rows.map((row) =>
      toGroup(row, this.products.list({ ...includeVariants }).filter((p) => p.groupId === row.id)),
    )
  }

  get(input: GroupIdInput): ProductGroup {
    const row = this.findGroup(input.id)
    if (!row) throw new AppError('NOT_FOUND', 'That product group could not be found.')
    return toGroup(row, this.variantsOf(row.id, true))
  }

  create(input: GroupCreateInput, actor: Actor): ProductGroup {
    const name = input.name.trim()
    const optionAxis = input.optionAxis.trim()
    this.assertGroupNameFree(name)
    this.assertCategoryActive(input.categoryId)
    this.images.assertReferenceExists(input.imagePath, input.thumbPath)

    const seenLabels = new Set<string>()
    const seenSkus = new Set<string>()
    const variants = input.variants.map((variant, index) => {
      const label = variant.variantLabel.trim()
      const sku = normalizeSku(variant.sku)
      const labelKey = label.toLowerCase()
      const skuKey = sku.toLowerCase()
      if (seenLabels.has(labelKey)) {
        const message = `${optionAxis} '${label}' already exists in ${name}.`
        throw new AppError('CONFLICT', message, { [`variants.${index}.variantLabel`]: message })
      }
      if (seenSkus.has(skuKey)) {
        const message = `SKU ${sku} is used more than once.`
        throw new AppError('CONFLICT', message, { [`variants.${index}.sku`]: message })
      }
      seenLabels.add(labelKey)
      seenSkus.add(skuKey)
      this.assertSkuFree(sku, undefined, `variants.${index}.sku`)
      return { ...variant, label, sku }
    })

    const id = randomUUID()
    const timestamp = new Date().toISOString()
    const defaultThreshold = this.settings.getInt(
      SETTING_KEYS.lowStockThresholdDefault,
      LOW_STOCK_THRESHOLD_DEFAULT,
    )

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO product_groups
             (id, name, option_axis, category_id, image_path, thumb_path, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(
          id,
          name,
          optionAxis,
          input.categoryId,
          input.imagePath ?? null,
          input.thumbPath ?? null,
          timestamp,
          timestamp,
        )

      variants.forEach((variant, position) => {
        const productId = randomUUID()
        const imagePath = variant.imagePath ?? input.imagePath ?? null
        const thumbPath = variant.thumbPath ?? input.thumbPath ?? null
        const tracked = variant.trackInventory
        const initialStock = tracked ? variant.initialStock : 0
        const threshold = variant.lowStockThreshold ?? defaultThreshold
        const displayName = variantDisplayName(name, variant.label)

        this.db
          .prepare(
            `INSERT INTO products
               (id, sku, name, category_id, price_centavos, cost_centavos, image_path, thumb_path,
                track_inventory, stock_qty, low_stock_threshold, is_active, created_at, updated_at,
                group_id, variant_label, variant_position)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            productId,
            variant.sku,
            displayName,
            input.categoryId,
            variant.priceCentavos,
            variant.costCentavos,
            imagePath,
            thumbPath,
            tracked ? 1 : 0,
            initialStock,
            threshold,
            variant.isActive ? 1 : 0,
            timestamp,
            timestamp,
            id,
            variant.label,
            position,
          )

        if (initialStock > 0) {
          this.db
            .prepare(
              `INSERT INTO inventory_movements
                 (id, product_id, type, quantity_delta, stock_before, stock_after,
                  reason, reference_type, reference_id, user_id, created_at)
               VALUES (?, ?, 'INITIAL', ?, 0, ?, 'Initial stock', NULL, NULL, ?, ?)`,
            )
            .run(randomUUID(), productId, initialStock, initialStock, actor.id, timestamp)
        }

        this.audit.record({
          userId: actor.id,
          username: actor.username,
          action: 'PRODUCT_CREATED',
          entity: 'product',
          entityId: productId,
          details: {
            sku: variant.sku,
            name: displayName,
            groupId: id,
            variantLabel: variant.label,
            priceCentavos: variant.priceCentavos,
            costCentavos: variant.costCentavos,
            initialStock,
            lowStockThreshold: threshold,
            trackInventory: tracked,
          },
          createdAt: timestamp,
        })
      })

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'PRODUCT_GROUP_CREATED',
        entity: 'product_group',
        entityId: id,
        details: {
          name,
          optionAxis,
          categoryId: input.categoryId,
          variantCount: variants.length,
        },
        createdAt: timestamp,
      })
    })

    return this.get({ id })
  }

  update(input: GroupUpdateInput, actor: Actor): ProductGroup {
    const existing = this.findGroup(input.id)
    if (!existing) throw new AppError('NOT_FOUND', 'That product group could not be found.')

    const name = input.name.trim()
    const optionAxis = input.optionAxis.trim()
    this.assertGroupNameFree(name, input.id)
    this.assertCategoryActive(input.categoryId)
    const nextImage = input.imagePath === undefined ? existing.image_path : input.imagePath
    const nextThumb = input.thumbPath === undefined ? existing.thumb_path : input.thumbPath
    this.images.assertReferenceExists(nextImage, nextThumb)

    const timestamp = new Date().toISOString()
    const imageChanged =
      existing.image_path !== nextImage || existing.thumb_path !== nextThumb
    const beforeVariants = this.variantRows(input.id)

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE product_groups
              SET name = ?, option_axis = ?, category_id = ?, image_path = ?, thumb_path = ?
            WHERE id = ?`,
        )
        .run(name, optionAxis, input.categoryId, nextImage, nextThumb, input.id)

      for (const variant of beforeVariants) {
        // Variants with their own override keep it; inherited images follow the group.
        const inherited =
          variant.image_path === existing.image_path &&
          variant.thumb_path === existing.thumb_path
        const variantImage = inherited ? nextImage : variant.image_path
        const variantThumb = inherited ? nextThumb : variant.thumb_path
        this.db
          .prepare(
            `UPDATE products
                SET name = ?, category_id = ?, image_path = ?, thumb_path = ?
              WHERE id = ?`,
          )
          .run(
            variantDisplayName(name, variant.variant_label),
            input.categoryId,
            variantImage,
            variantThumb,
            variant.id,
          )
      }

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'PRODUCT_GROUP_UPDATED',
        entity: 'product_group',
        entityId: input.id,
        details: {
          before: {
            name: existing.name,
            optionAxis: existing.option_axis,
            categoryId: existing.category_id,
            imagePath: existing.image_path,
          },
          after: { name, optionAxis, categoryId: input.categoryId, imagePath: nextImage },
        },
        createdAt: timestamp,
      })
    })

    if (imageChanged) {
      this.deleteUnreferencedImage(existing.image_path, existing.thumb_path)
    }
    return this.get({ id: input.id })
  }

  setActive(input: ProductSetActiveInput, actor: Actor): ProductGroup {
    const existing = this.findGroup(input.id)
    if (!existing) throw new AppError('NOT_FOUND', 'That product group could not be found.')
    const wasActive = Number(existing.is_active) === 1
    if (wasActive === input.active) return this.get({ id: input.id })

    if (input.active) {
      const category = this.db
        .prepare('SELECT is_active FROM categories WHERE id = ?')
        .get<{ is_active: number }>(existing.category_id)
      if (!category || Number(category.is_active) !== 1) {
        throw new AppError('CONFLICT', 'Restore the category first.')
      }
    }

    const timestamp = new Date().toISOString()
    const variants = this.variantRows(input.id)

    withTransaction(this.db, () => {
      this.db
        .prepare('UPDATE product_groups SET is_active = ? WHERE id = ?')
        .run(input.active ? 1 : 0, input.id)
      for (const variant of variants) {
        if ((Number(variant.is_active) === 1) === input.active) continue
        this.db
          .prepare('UPDATE products SET is_active = ? WHERE id = ?')
          .run(input.active ? 1 : 0, variant.id)
        this.audit.record({
          userId: actor.id,
          username: actor.username,
          action: input.active ? 'PRODUCT_RESTORED' : 'PRODUCT_ARCHIVED',
          entity: 'product',
          entityId: variant.id,
          details: { sku: variant.sku, name: variant.name },
          createdAt: timestamp,
        })
      }
      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: input.active ? 'PRODUCT_GROUP_RESTORED' : 'PRODUCT_GROUP_ARCHIVED',
        entity: 'product_group',
        entityId: input.id,
        details: {
          name: existing.name,
          optionAxis: existing.option_axis,
          variantCount: variants.length,
        },
        createdAt: timestamp,
      })
    })

    return this.get({ id: input.id })
  }

  delete(input: GroupIdInput, actor: Actor): { ok: true } {
    const existing = this.findGroup(input.id)
    if (!existing) throw new AppError('NOT_FOUND', 'That product group could not be found.')
    if (Number(existing.is_active) === 1) {
      throw new AppError('CONFLICT', 'Archive this product group before deleting it.')
    }

    const variants = this.variantRows(input.id)
    for (const variant of variants) {
      const sales = this.db
        .prepare('SELECT COUNT(*) AS total FROM sale_items WHERE product_id = ?')
        .get<{ total: number }>(variant.id)
      const movements = this.db
        .prepare('SELECT COUNT(*) AS total FROM inventory_movements WHERE product_id = ?')
        .get<{ total: number }>(variant.id)
      if (Number(sales?.total ?? 0) > 0 || Number(movements?.total ?? 0) > 0) {
        throw new AppError(
          'CONFLICT',
          'This product appears in sales or stock history. Archive it instead.',
        )
      }
    }

    const timestamp = new Date().toISOString()
    withTransaction(this.db, () => {
      for (const variant of variants) {
        this.db.prepare('DELETE FROM products WHERE id = ?').run(variant.id)
      }
      this.db.prepare('DELETE FROM product_groups WHERE id = ?').run(input.id)
      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'PRODUCT_GROUP_DELETED',
        entity: 'product_group',
        entityId: input.id,
        details: { name: existing.name, optionAxis: existing.option_axis },
        createdAt: timestamp,
      })
    })

    for (const variant of variants) {
      this.images.deleteFiles(variant.image_path, variant.thumb_path)
    }
    this.deleteUnreferencedImage(existing.image_path, existing.thumb_path)
    return { ok: true }
  }

  createVariant(input: VariantCreateInput, actor: Actor): Product {
    const group = this.findGroup(input.groupId)
    if (!group) throw new AppError('NOT_FOUND', 'That product group could not be found.')
    if (Number(group.is_active) !== 1) {
      throw new AppError('CONFLICT', 'Restore the product group first.')
    }

    const label = input.variantLabel.trim()
    const sku = normalizeSku(input.sku)
    this.assertLabelFree(group.id, label)
    this.assertSkuFree(sku)
    this.assertVariantLimit(group.id, 1)
    const nextPosition = this.db
      .prepare('SELECT COALESCE(MAX(variant_position), -1) + 1 AS next FROM products WHERE group_id = ?')
      .get<{ next: number }>(group.id)
    this.images.assertReferenceExists(input.imagePath, input.thumbPath)

    const id = randomUUID()
    const timestamp = new Date().toISOString()
    const tracked = input.trackInventory
    const initialStock = tracked ? input.initialStock : 0
    const threshold =
      input.lowStockThreshold ??
      this.settings.getInt(SETTING_KEYS.lowStockThresholdDefault, LOW_STOCK_THRESHOLD_DEFAULT)
    const displayName = variantDisplayName(group.name, label)
    const imagePath = input.imagePath ?? group.image_path
    const thumbPath = input.thumbPath ?? group.thumb_path

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO products
             (id, sku, name, category_id, price_centavos, cost_centavos, image_path, thumb_path,
              track_inventory, stock_qty, low_stock_threshold, is_active, created_at, updated_at,
              group_id, variant_label, variant_position)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          sku,
          displayName,
          group.category_id,
          input.priceCentavos,
          input.costCentavos,
          imagePath,
          thumbPath,
          tracked ? 1 : 0,
          initialStock,
          threshold,
          input.isActive ? 1 : 0,
          timestamp,
          timestamp,
          group.id,
          label,
          Number(nextPosition?.next ?? 0),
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
          name: displayName,
          groupId: group.id,
          variantLabel: label,
          priceCentavos: input.priceCentavos,
          initialStock,
        },
        createdAt: timestamp,
      })
    })

    return this.products.get({ id })
  }

  updateVariant(input: VariantUpdateInput, actor: Actor): Product {
    const existing = this.findVariant(input.id)
    const group = this.findGroup(existing.group_id)
    if (!group) throw new AppError('NOT_FOUND', 'That product group could not be found.')

    const label = input.variantLabel.trim()
    const sku = normalizeSku(input.sku)
    this.assertLabelFree(group.id, label, existing.id)
    this.assertSkuFree(sku, existing.id)

    const nextImage = input.imagePath === undefined ? existing.image_path : input.imagePath
    const nextThumb = input.thumbPath === undefined ? existing.thumb_path : input.thumbPath
    this.images.assertReferenceExists(nextImage, nextThumb)

    const wasActive = Number(existing.is_active) === 1
    const willBeActive = input.isActive
    if (!wasActive && willBeActive && Number(group.is_active) !== 1) {
      throw new AppError('CONFLICT', 'Restore the product group first.')
    }
    const threshold = input.lowStockThreshold ?? Number(existing.low_stock_threshold)
    const displayName = variantDisplayName(group.name, label)
    const timestamp = new Date().toISOString()

    withTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE products
              SET sku = ?, name = ?, variant_label = ?, price_centavos = ?, cost_centavos = ?,
                  image_path = ?, thumb_path = ?, track_inventory = ?, low_stock_threshold = ?,
                  is_active = ?
            WHERE id = ?`,
        )
        .run(
          sku,
          displayName,
          label,
          input.priceCentavos,
          input.costCentavos,
          nextImage,
          nextThumb,
          input.trackInventory ? 1 : 0,
          threshold,
          willBeActive ? 1 : 0,
          existing.id,
        )

      const action =
        wasActive === willBeActive
          ? 'PRODUCT_UPDATED'
          : willBeActive
            ? 'PRODUCT_RESTORED'
            : 'PRODUCT_ARCHIVED'
      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action,
        entity: 'product',
        entityId: existing.id,
        details: {
          before: {
            sku: existing.sku,
            name: existing.name,
            variantLabel: existing.variant_label,
            priceCentavos: Number(existing.price_centavos),
          },
          after: {
            sku,
            name: displayName,
            variantLabel: label,
            priceCentavos: input.priceCentavos,
          },
        },
        createdAt: timestamp,
      })
    })

    if (
      (existing.image_path && existing.image_path !== nextImage) ||
      (existing.thumb_path && existing.thumb_path !== nextThumb)
    ) {
      this.deleteUnreferencedImage(existing.image_path, existing.thumb_path)
    }
    return this.products.get({ id: existing.id })
  }

  setVariantActive(input: ProductSetActiveInput, actor: Actor): Product {
    const existing = this.findVariant(input.id)
    if ((Number(existing.is_active) === 1) === input.active) {
      return this.products.get({ id: existing.id })
    }
    if (input.active) {
      this.assertCategoryActive(existing.category_id)
      const group = this.findGroup(existing.group_id)
      if (!group || Number(group.is_active) !== 1) {
        throw new AppError('CONFLICT', 'Restore the product group first.')
      }
    }

    const timestamp = new Date().toISOString()
    withTransaction(this.db, () => {
      this.db
        .prepare('UPDATE products SET is_active = ? WHERE id = ?')
        .run(input.active ? 1 : 0, existing.id)
      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: input.active ? 'PRODUCT_RESTORED' : 'PRODUCT_ARCHIVED',
        entity: 'product',
        entityId: existing.id,
        details: { sku: existing.sku, name: existing.name },
        createdAt: timestamp,
      })
    })
    return this.products.get({ id: existing.id })
  }

  private variantsOf(groupId: string, includeArchived = false): Product[] {
    return this.products
      .list(includeArchived ? { includeArchived: true } : {})
      .filter((product) => product.groupId === groupId)
      .sort((a, b) => (a.variantPosition ?? 0) - (b.variantPosition ?? 0))
  }

  private variantRows(groupId: string): VariantRow[] {
    return this.db
      .prepare('SELECT * FROM products WHERE group_id = ? ORDER BY variant_position ASC')
      .all<VariantRow>(groupId)
  }

  private findVariant(id: string): VariantRow {
    const row = this.db
      .prepare('SELECT * FROM products WHERE id = ?')
      .get<VariantRow>(id)
    if (!row || !row.group_id) {
      throw new AppError('NOT_FOUND', 'That variant could not be found.')
    }
    return row
  }

  private findGroup(id: string): GroupRow | undefined {
    return this.db.prepare(`${SELECT_GROUP} WHERE g.id = ?`).get<GroupRow>(id)
  }

  private assertGroupNameFree(name: string, excludeId?: string): void {
    const row = this.db
      .prepare('SELECT id, name FROM product_groups WHERE name = ?')
      .get<{ id: string; name: string }>(name)
    if (row && row.id !== excludeId) {
      const message = `A group named ${row.name} already exists.`
      throw new AppError('CONFLICT', message, { name: message })
    }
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

  private assertSkuFree(sku: string, excludeId?: string, field = 'sku'): void {
    const owner = this.db
      .prepare('SELECT id, name FROM products WHERE sku = ?')
      .get<{ id: string; name: string }>(sku)
    if (owner && owner.id !== excludeId) {
      const message = `SKU ${sku} is already used by ${owner.name}.`
      throw new AppError('CONFLICT', message, { [field]: message })
    }
  }

  private assertLabelFree(groupId: string, label: string, excludeId?: string): void {
    const owner = this.db
      .prepare('SELECT id, variant_label FROM products WHERE group_id = ? AND variant_label = ?')
      .get<{ id: string; variant_label: string }>(groupId, label)
    if (owner && owner.id !== excludeId) {
      const group = this.findGroup(groupId)
      const message = `${group?.option_axis ?? 'Option'} '${label}' already exists in ${group?.name ?? 'this group'}.`
      throw new AppError('CONFLICT', message, { variantLabel: message })
    }
  }

  private assertVariantLimit(groupId: string, adding: number): void {
    const count = this.db
      .prepare('SELECT COUNT(*) AS total FROM products WHERE group_id = ?')
      .get<{ total: number }>(groupId)
    if (Number(count?.total ?? 0) + adding > MAX_VARIANTS_PER_GROUP) {
      throw validationError(
        `A group can have at most ${MAX_VARIANTS_PER_GROUP} variants.`,
        'variants',
      )
    }
  }

  /** Removes an imported image only when no group or product still references it. */
  private deleteUnreferencedImage(imagePath: string | null, thumbPath: string | null): void {
    if (!imagePath || !thumbPath) return
    const groupRefs = this.db
      .prepare('SELECT COUNT(*) AS total FROM product_groups WHERE image_path = ?')
      .get<{ total: number }>(imagePath)
    const productRefs = this.db
      .prepare('SELECT COUNT(*) AS total FROM products WHERE image_path = ?')
      .get<{ total: number }>(imagePath)
    if (Number(groupRefs?.total ?? 0) === 0 && Number(productRefs?.total ?? 0) === 0) {
      this.images.deleteFiles(imagePath, thumbPath)
    }
  }
}
