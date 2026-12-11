import { randomUUID } from 'node:crypto'
import { computeStockState } from '../../shared/products'
import {
  adjustmentDelta,
  adjustmentQuantityError,
  dayKeyEndExclusiveIso,
  dayKeyStartIso,
  normalizeReason,
  reasonError,
  stockValueCentavos,
} from '../../shared/inventory'
import { AppError } from '../../shared/errors'
import type {
  InventoryAdjustInput,
  InventoryListInput,
  InventoryMovementsInput,
} from '../../shared/schemas'
import type {
  AdjustStockResult,
  InventoryListResult,
  InventoryMismatch,
  InventoryMovement,
  InventoryMovementPage,
  InventoryReconcileResult,
  InventorySummary,
  StockRow,
} from '../../shared/types'
import type { DatabasePort } from '../db/port'
import { withTransaction } from '../db/transaction'
import type { Actor } from './actor'
import type { AuditService } from './audit.service'

interface StockQueryRow {
  id: string
  name: string
  sku: string
  category_id: string
  category_name: string
  stock_qty: number
  low_stock_threshold: number
  cost_centavos: number
  last_movement_at: string | null
}

interface SummaryRow {
  total_value: number | null
  low_count: number | null
  out_count: number | null
}

interface ProductStockRow {
  id: string
  name: string
  sku: string
  track_inventory: number
  stock_qty: number
  low_stock_threshold: number
}

interface MovementRow {
  id: string
  product_id: string
  product_name: string
  type: InventoryMovement['type']
  quantity_delta: number
  stock_before: number
  stock_after: number
  reason: string | null
  user_name: string | null
  created_at: string
  reference_type: InventoryMovement['referenceType']
  reference_id: string | null
}

interface ReconcileRow {
  id: string
  name: string
  stock_qty: number
  ledger_sum: number | null
}

const SELECT_MOVEMENT = `
  SELECT m.id, m.product_id, p.name AS product_name, m.type,
         m.quantity_delta, m.stock_before, m.stock_after, m.reason,
         COALESCE(u.full_name, u.username) AS user_name,
         m.created_at, m.reference_type, m.reference_id
    FROM inventory_movements m
    JOIN products p ON p.id = m.product_id
    LEFT JOIN users u ON u.id = m.user_id`

function toMovement(row: MovementRow): InventoryMovement {
  return {
    id: row.id,
    productId: row.product_id,
    productName: row.product_name,
    type: row.type,
    quantityDelta: Number(row.quantity_delta),
    stockBefore: Number(row.stock_before),
    stockAfter: Number(row.stock_after),
    reason: row.reason,
    userName: row.user_name,
    createdAt: row.created_at,
    referenceType: row.reference_type,
    referenceId: row.reference_id,
  }
}

function toStockRow(row: StockQueryRow): StockRow {
  const stockQty = Number(row.stock_qty)
  const threshold = Number(row.low_stock_threshold)
  const costCentavos = Number(row.cost_centavos)
  return {
    productId: row.id,
    name: row.name,
    sku: row.sku,
    categoryId: row.category_id,
    categoryName: row.category_name,
    stockQty,
    lowStockThreshold: threshold,
    stockState: computeStockState(true, stockQty, threshold),
    costCentavos,
    stockValueCentavos: stockValueCentavos(stockQty, costCentavos),
    lastMovementAt: row.last_movement_at,
  }
}

function validationError(message: string, field: string): AppError {
  return new AppError('VALIDATION_ERROR', message, { [field]: message })
}

/**
 * Inventory rules (feature 05): stock levels, the append-only movement ledger,
 * manual adjustments and ledger reconciliation. `products.stock_qty` is the
 * cached running balance and every change here writes the matching movement in
 * the same transaction.
 */
export class InventoryService {
  constructor(
    private readonly db: DatabasePort,
    private readonly audit: AuditService,
  ) {}

  list(input: InventoryListInput = {}): InventoryListResult {
    const clauses = ['p.track_inventory = 1', 'p.is_active = 1']
    const params: (string | number)[] = []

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
      clauses.push('p.stock_qty > 0 AND p.stock_qty <= p.low_stock_threshold')
    }
    if (input.outOfStockOnly) {
      clauses.push('p.stock_qty = 0')
    }

    const rows = this.db
      .prepare(
        `SELECT p.id, p.name, p.sku, p.category_id, c.name AS category_name,
                p.stock_qty, p.low_stock_threshold, p.cost_centavos,
                (SELECT MAX(m.created_at)
                   FROM inventory_movements m
                  WHERE m.product_id = p.id) AS last_movement_at
           FROM products p
           JOIN categories c ON c.id = p.category_id
          WHERE ${clauses.join(' AND ')}
          ORDER BY p.name COLLATE NOCASE ASC, p.sku COLLATE NOCASE ASC`,
      )
      .all<StockQueryRow>(...params)

    return { rows: rows.map(toStockRow), summary: this.summary() }
  }

  /** Totals over every active tracked product, so filters never hide the headline. */
  private summary(): InventorySummary {
    const row = this.db
      .prepare(
        `SELECT SUM(p.stock_qty * p.cost_centavos) AS total_value,
                SUM(CASE WHEN p.stock_qty > 0 AND p.stock_qty <= p.low_stock_threshold
                         THEN 1 ELSE 0 END) AS low_count,
                SUM(CASE WHEN p.stock_qty = 0 THEN 1 ELSE 0 END) AS out_count
           FROM products p
          WHERE p.track_inventory = 1 AND p.is_active = 1`,
      )
      .get<SummaryRow>()
    return {
      totalStockValueCentavos: Number(row?.total_value ?? 0),
      lowStockCount: Number(row?.low_count ?? 0),
      outOfStockCount: Number(row?.out_count ?? 0),
    }
  }

  movements(input: InventoryMovementsInput): InventoryMovementPage {
    const clauses: string[] = []
    const params: (string | number)[] = []

    if (input.productId) {
      clauses.push('m.product_id = ?')
      params.push(input.productId)
    }
    if (input.type) {
      clauses.push('m.type = ?')
      params.push(input.type)
    }
    if (input.from) {
      clauses.push('m.created_at >= ?')
      params.push(dayKeyStartIso(input.from))
    }
    if (input.to) {
      clauses.push('m.created_at < ?')
      params.push(dayKeyEndExclusiveIso(input.to))
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const limit = input.limit ?? 50
    const offset = input.offset ?? 0

    const totalRow = this.db
      .prepare(`SELECT COUNT(*) AS total FROM inventory_movements m ${where}`)
      .get<{ total: number }>(...params)
    const rows = this.db
      .prepare(
        `${SELECT_MOVEMENT}
          ${where}
          ORDER BY m.created_at DESC, m.rowid DESC
          LIMIT ? OFFSET ?`,
      )
      .all<MovementRow>(...params, limit, offset)

    return {
      rows: rows.map(toMovement),
      total: Number(totalRow?.total ?? 0),
      limit,
      offset,
    }
  }

  adjust(input: InventoryAdjustInput, actor: Actor): AdjustStockResult {
    const reason = normalizeReason(input.reason)
    const reasonIssue = reasonError(reason)
    if (reasonIssue) throw validationError(reasonIssue, 'reason')

    let movementId = ''
    let stockQty = 0
    let stockState: AdjustStockResult['stockState'] = 'IN_STOCK'

    withTransaction(this.db, () => {
      const product = this.findStockProduct(input.productId)
      if (!product) throw new AppError('NOT_FOUND', 'That product could not be found.')
      if (Number(product.track_inventory) !== 1) {
        throw new AppError('CONFLICT', 'This product does not track inventory.')
      }

      const before = Number(product.stock_qty)
      if (input.expectedStock !== undefined && input.expectedStock !== before) {
        throw new AppError(
          'CONFLICT',
          'Stock changed while you were editing. Review the new quantity.',
        )
      }

      const quantityIssue = adjustmentQuantityError(input.type, before, input.quantity)
      if (quantityIssue) throw validationError(quantityIssue, 'quantity')

      const delta = adjustmentDelta(input.type, before, input.quantity)
      const after = before + delta

      const timestamp = new Date().toISOString()
      movementId = randomUUID()

      this.db
        .prepare(
          `INSERT INTO inventory_movements
             (id, product_id, type, quantity_delta, stock_before, stock_after,
              reason, reference_type, reference_id, user_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'MANUAL', NULL, ?, ?)`,
        )
        .run(
          movementId,
          product.id,
          input.type,
          delta,
          before,
          after,
          reason,
          actor.id,
          timestamp,
        )

      this.db
        .prepare('UPDATE products SET stock_qty = ? WHERE id = ?')
        .run(after, product.id)

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'STOCK_ADJUSTED',
        entity: 'product',
        entityId: product.id,
        details: {
          sku: product.sku,
          name: product.name,
          type: input.type,
          quantity: input.quantity,
          reason,
          stockBefore: before,
          stockAfter: after,
          quantityDelta: delta,
        },
        createdAt: timestamp,
      })

      stockQty = after
      stockState = computeStockState(true, after, Number(product.low_stock_threshold))
    })

    const movement = this.findMovement(movementId)
    if (!movement) throw new AppError('DB_ERROR', 'Stock was not changed. Please try again.')
    return { movement, stockQty, stockState }
  }

  /**
   * FR-INV-12 / FR-INV-13: read-only comparison of the cached balance with the
   * ledger sum for every tracked product. Untracked products have no ledger.
   */
  reconcile(): InventoryReconcileResult {
    const rows = this.db
      .prepare(
        `SELECT p.id, p.name, p.stock_qty,
                (SELECT SUM(m.quantity_delta)
                   FROM inventory_movements m
                  WHERE m.product_id = p.id) AS ledger_sum
           FROM products p
          WHERE p.track_inventory = 1
          ORDER BY p.name COLLATE NOCASE ASC`,
      )
      .all<ReconcileRow>()

    const mismatches: InventoryMismatch[] = []
    for (const row of rows) {
      const stockQty = Number(row.stock_qty)
      const ledgerSum = Number(row.ledger_sum ?? 0)
      if (stockQty !== ledgerSum) {
        mismatches.push({ productId: row.id, name: row.name, stockQty, ledgerSum })
      }
    }
    return { checked: rows.length, mismatches }
  }

  private findStockProduct(id: string): ProductStockRow | undefined {
    return this.db
      .prepare(
        `SELECT id, name, sku, track_inventory, stock_qty, low_stock_threshold
           FROM products WHERE id = ?`,
      )
      .get<ProductStockRow>(id)
  }

  private findMovement(id: string): InventoryMovement | undefined {
    const row = this.db
      .prepare(`${SELECT_MOVEMENT} WHERE m.id = ?`)
      .get<MovementRow>(id)
    return row ? toMovement(row) : undefined
  }
}
