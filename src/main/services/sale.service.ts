import { randomUUID } from 'node:crypto'
import { PAYMENT_METHOD_LABELS, SETTING_KEYS } from '../../shared/constants'
import type { DiscountType, PaymentMethod, Role, SaleStatus } from '../../shared/constants'
import { AppError } from '../../shared/errors'
import { computeCartTotals, discountLabel, exceedsDiscountCap } from '../../shared/pricing'
import type { DiscountConfig, PricedLine, TaxConfig } from '../../shared/pricing'
import {
  canViewReceipt,
  receiptStatusFromSale,
} from '../../shared/receipt'
import type { ReceiptDTO, ReceiptItem, ReceiptVoid } from '../../shared/receipt'
import {
  cashShortfallMessage,
  formatReceiptNo,
  normalizePaymentReference,
  receiptDayKey,
} from '../../shared/sales'
import type { SaleFinalizeInput, SaleListInput, SaleVoidInput } from '../../shared/schemas'
import { SALES_HISTORY_PAGE_SIZE } from '../../shared/schemas'
import type {
  FinalizeSaleResult,
  SaleDetail,
  SaleDetailItem,
  SaleListResult,
  SaleSummary,
  SalesContext,
} from '../../shared/types'
import type { DatabasePort } from '../db/port'
import { withTransaction } from '../db/transaction'
import type { AuditService } from './audit.service'
import type { SettingsService } from './settings.service'

/** Identity needed to attribute a sale; extends the audit actor with a display name. */
export interface SaleActor {
  id: string
  username: string
  fullName: string
  role: Role
}

interface SaleProductRow {
  id: string
  sku: string
  name: string
  price_centavos: number
  track_inventory: number
  stock_qty: number
  is_active: number
}

interface SaleRecordRow {
  id: string
  receipt_no: string
  cashier_id: string
  cashier_name: string
  subtotal_centavos: number
  discount_type: string
  discount_value: number
  discount_centavos: number
  tax_rate_bp: number
  tax_inclusive: number
  tax_centavos: number
  total_centavos: number
  item_count: number
  payment_method: string
  status: string
  amount_tendered_centavos: number | null
  change_centavos: number | null
  payment_reference: string | null
  void_reason: string | null
  voided_at: string | null
  created_at: string
  voided_by_name: string | null
}

interface SaleItemRecordRow {
  product_id: string
  product_name: string
  sku: string
  unit_price_centavos: number
  quantity: number
  line_total_centavos: number
  position: number
}

const CART_STALE_MESSAGE =
  'Some items changed since they were added. Refresh the cart and try again.'

function clampRateBp(value: number): number {
  return Math.min(Math.max(0, Math.trunc(value)), 10_000)
}

function localDayStart(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0)
}

function parseLocalDay(day: string): Date {
  const [ys, ms, ds] = day.split('-')
  const y = Number(ys)
  const m = Number(ms)
  const d = Number(ds)
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0)
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function dayDiffInclusive(from: Date, toExclusive: Date): number {
  return Math.round((toExclusive.getTime() - from.getTime()) / 86_400_000)
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}

function todayLocalYmd(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Sales rules (feature 03): context for pricing and one atomic finalize that
 * reloads products, recomputes totals, allocates a receipt number, writes the
 * sale, decrements tracked stock with ledger movements and records the audit
 * row — all inside a single `BEGIN IMMEDIATE` transaction.
 */
export class SaleService {
  constructor(
    private readonly db: DatabasePort,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  /** Store header, tax config and the caller's effective discount cap. */
  context(role: Role): SalesContext {
    const profile = this.settings.storeProfile()
    return {
      store: {
        name: profile.name,
        address: profile.address,
        contact: profile.contact,
        tin: profile.tin,
        receiptFooter: profile.receiptFooter,
      },
      tax: this.taxConfig(),
      discountCapPercent:
        role === 'CASHIER'
          ? this.settings.getInt(SETTING_KEYS.maxCashierDiscountPercent, 10)
          : null,
    }
  }

  /**
   * Full sale record plus its receipt projection (feature 07 §7). Item lines
   * are always read from the immutable `sale_items` snapshots; only the store
   * header and footer come from current settings.
   */
  get(saleId: string, actor: SaleActor): SaleDetail {
    const row = this.db
      .prepare(
        `SELECT s.id, s.receipt_no, s.cashier_id, s.cashier_name, s.subtotal_centavos,
                s.discount_type, s.discount_value, s.discount_centavos, s.tax_rate_bp,
                s.tax_inclusive, s.tax_centavos, s.total_centavos, s.item_count,
                s.payment_method, s.status, s.amount_tendered_centavos, s.change_centavos,
                s.payment_reference, s.void_reason, s.voided_at, s.created_at,
                u.full_name AS voided_by_name
           FROM sales s
           LEFT JOIN users u ON u.id = s.voided_by
          WHERE s.id = ?`,
      )
      .get<SaleRecordRow>(saleId)

    if (!row) throw new AppError('NOT_FOUND', 'Receipt not found.')
    if (
      !canViewReceipt(actor.role, actor.id, {
        cashierId: row.cashier_id,
        createdAt: row.created_at,
      })
    ) {
      throw new AppError('FORBIDDEN', 'You do not have permission to view that receipt.')
    }

    const items = this.db
      .prepare(
        `SELECT product_id, product_name, sku, unit_price_centavos, quantity,
                line_total_centavos, position
           FROM sale_items
          WHERE sale_id = ?
          ORDER BY position`,
      )
      .all<SaleItemRecordRow>(saleId)
      .map<SaleDetailItem>((item) => ({
        productId: item.product_id,
        name: item.product_name,
        sku: item.sku,
        quantity: Number(item.quantity),
        unitPriceCentavos: Number(item.unit_price_centavos),
        lineTotalCentavos: Number(item.line_total_centavos),
        position: Number(item.position),
      }))

    return {
      id: row.id,
      receiptNo: row.receipt_no,
      status: row.status as SaleStatus,
      createdAt: row.created_at,
      cashierId: row.cashier_id,
      cashierName: row.cashier_name,
      subtotalCentavos: Number(row.subtotal_centavos),
      discountType: row.discount_type as DiscountType,
      discountValue: Number(row.discount_value),
      discountCentavos: Number(row.discount_centavos),
      taxRateBp: Number(row.tax_rate_bp),
      taxInclusive: Number(row.tax_inclusive) === 1,
      taxCentavos: Number(row.tax_centavos),
      totalCentavos: Number(row.total_centavos),
      itemCount: Number(row.item_count),
      paymentMethod: row.payment_method as PaymentMethod,
      amountTenderedCentavos:
        row.amount_tendered_centavos === null ? null : Number(row.amount_tendered_centavos),
      changeCentavos: row.change_centavos === null ? null : Number(row.change_centavos),
      paymentReference: row.payment_reference,
      void: this.voidFromRow(row),
      items,
      receipt: this.receiptFromRow(row, items),
    }
  }

  /** Receipt projection for one sale, permission-checked exactly like `get`. */
  receipt(saleId: string, actor: SaleActor): ReceiptDTO {
    return this.get(saleId, actor).receipt
  }

  list(input: SaleListInput, actor: SaleActor): SaleListResult {
    const pageSize = SALES_HISTORY_PAGE_SIZE
    const page = Math.max(1, Math.trunc(input.page))
    const { where, params } = this.buildHistoryWhere(input, actor)

    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS total FROM sales s ${where}`)
      .get<{ total: number }>(...params)
    const total = Number(countRow?.total ?? 0)
    const totalPages = Math.max(1, Math.ceil(total / pageSize))
    const safePage = Math.min(page, totalPages)
    const offset = (safePage - 1) * pageSize

    const rows = this.db
      .prepare(
        `SELECT s.id, s.receipt_no, s.created_at, s.cashier_id, s.cashier_name,
                s.item_count, s.subtotal_centavos, s.discount_centavos, s.tax_centavos,
                s.total_centavos, s.payment_method, s.status, s.void_reason,
                s.voided_at, u.full_name AS voided_by_name
           FROM sales s
           LEFT JOIN users u ON u.id = s.voided_by
          ${where}
          ORDER BY s.created_at DESC, s.id DESC
          LIMIT ? OFFSET ?`,
      )
      .all<SaleRecordRow & { cashier_id: string }>(...params, pageSize, offset)
      .map<SaleSummary>((row) => ({
        id: row.id,
        receiptNo: row.receipt_no,
        createdAt: row.created_at,
        cashierId: row.cashier_id,
        cashierName: row.cashier_name,
        itemCount: Number(row.item_count),
        subtotalCentavos: Number(row.subtotal_centavos),
        discountCentavos: Number(row.discount_centavos),
        taxCentavos: Number(row.tax_centavos),
        totalCentavos: Number(row.total_centavos),
        paymentMethod: row.payment_method as PaymentMethod,
        status: row.status as SaleStatus,
        voidReason: row.void_reason,
        voidedByName: row.voided_by_name,
        voidedAt: row.voided_at,
      }))

    return { rows, page: safePage, pageSize, total, totalPages }
  }

  cashierOptions(actor: SaleActor): { id: string; name: string }[] {
    if (actor.role === 'CASHIER') {
      return [{ id: actor.id, name: actor.fullName }]
    }
    return this.db
      .prepare(
        `SELECT DISTINCT cashier_id AS id, cashier_name AS name
           FROM sales
          ORDER BY cashier_name COLLATE NOCASE`,
      )
      .all<{ id: string; name: string }>()
  }

  /** All rows for CSV export (no pagination), same filters and ordering. */
  listForExport(input: SaleListInput, actor: SaleActor): SaleSummary[] {
    const { where, params } = this.buildHistoryWhere(input, actor)
    return this.db
      .prepare(
        `SELECT s.id, s.receipt_no, s.created_at, s.cashier_id, s.cashier_name,
                s.item_count, s.subtotal_centavos, s.discount_centavos, s.tax_centavos,
                s.total_centavos, s.payment_method, s.status, s.void_reason,
                s.voided_at, u.full_name AS voided_by_name
           FROM sales s
           LEFT JOIN users u ON u.id = s.voided_by
          ${where}
          ORDER BY s.created_at DESC, s.id DESC`,
      )
      .all<SaleRecordRow & { cashier_id: string }>(...params)
      .map<SaleSummary>((row) => ({
        id: row.id,
        receiptNo: row.receipt_no,
        createdAt: row.created_at,
        cashierId: row.cashier_id,
        cashierName: row.cashier_name,
        itemCount: Number(row.item_count),
        subtotalCentavos: Number(row.subtotal_centavos),
        discountCentavos: Number(row.discount_centavos),
        taxCentavos: Number(row.tax_centavos),
        totalCentavos: Number(row.total_centavos),
        paymentMethod: row.payment_method as PaymentMethod,
        status: row.status as SaleStatus,
        voidReason: row.void_reason,
        voidedByName: row.voided_by_name,
        voidedAt: row.voided_at,
      }))
  }

  voidSale(input: SaleVoidInput, actor: SaleActor): SaleDetail {
    return withTransaction(this.db, () => {
      const row = this.db
        .prepare('SELECT id, receipt_no, status, cashier_id FROM sales WHERE id = ?')
        .get<{ id: string; receipt_no: string; status: string; cashier_id: string }>(input.saleId)

      if (!row) throw new AppError('NOT_FOUND', 'Sale not found.')
      if (row.status === 'VOIDED') {
        throw new AppError('SALE_ALREADY_VOIDED', 'This sale is already voided.')
      }
      if (row.status !== 'COMPLETED') {
        throw new AppError('CONFLICT', 'Only completed sales can be voided.')
      }

      const reason = input.reason.trim()
      if (reason.length < 5) {
        throw new AppError('VALIDATION_ERROR', 'Enter a reason (at least 5 characters).')
      }

      const timestamp = new Date().toISOString()
      const updated = this.db
        .prepare(
          `UPDATE sales
              SET status = 'VOIDED',
                  voided_by = ?,
                  void_reason = ?,
                  voided_at = ?
            WHERE id = ? AND status = 'COMPLETED'`,
        )
        .run(actor.id, reason, timestamp, input.saleId)

      if (Number(updated.changes) !== 1) {
        // Another transaction won the race.
        const current = this.db
          .prepare('SELECT status FROM sales WHERE id = ?')
          .get<{ status: string }>(input.saleId)
        if (current?.status === 'VOIDED') {
          throw new AppError('SALE_ALREADY_VOIDED', 'This sale is already voided.')
        }
        throw new AppError('CONFLICT', 'The sale could not be voided. Please try again.')
      }

      const items = this.db
        .prepare(
          `SELECT id, product_id, quantity
             FROM sale_items
            WHERE sale_id = ?
            ORDER BY position`,
        )
        .all<{ id: string; product_id: string; quantity: number }>(input.saleId)

      let restoredLines = 0
      for (const item of items) {
        const product = this.db
          .prepare('SELECT id, track_inventory, stock_qty FROM products WHERE id = ?')
          .get<{ id: string; track_inventory: number; stock_qty: number }>(item.product_id)
        if (!product || Number(product.track_inventory) !== 1) continue

        const before = Number(product.stock_qty)
        const qty = Number(item.quantity)
        const after = before + qty
        this.db.prepare('UPDATE products SET stock_qty = ? WHERE id = ?').run(after, product.id)
        this.db
          .prepare(
            `INSERT INTO inventory_movements
               (id, product_id, type, quantity_delta, stock_before, stock_after,
                reason, reference_type, reference_id, user_id, created_at)
             VALUES (?, ?, 'VOID_RETURN', ?, ?, ?, NULL, 'SALE', ?, ?, ?)`,
          )
          .run(randomUUID(), product.id, qty, before, after, input.saleId, actor.id, timestamp)
        restoredLines += 1
      }

      this.audit.record({
        userId: actor.id,
        username: actor.username,
        action: 'SALE_VOIDED',
        entity: 'sale',
        entityId: input.saleId,
        details: {
          receiptNo: row.receipt_no,
          reason,
          restoredLines,
        },
        createdAt: timestamp,
      })

      // get() is safe here: Manager/Admin only can reach voidSale.
      return this.get(input.saleId, actor)
    })
  }

  private buildHistoryWhere(
    input: SaleListInput,
    actor: SaleActor,
  ): { where: string; params: (string | number)[] } {
    const now = new Date()
    let fromDay: string
    let toDayInclusive: string
    let cashierId: string | undefined

    if (actor.role === 'CASHIER') {
      const today = todayLocalYmd(now)
      fromDay = today
      toDayInclusive = today
      cashierId = actor.id
    } else {
      fromDay = input.from ?? todayLocalYmd(now)
      toDayInclusive = input.to ?? fromDay
      cashierId = input.cashierId
    }

    const from = localDayStart(parseLocalDay(fromDay))
    const toExclusive = addDays(localDayStart(parseLocalDay(toDayInclusive)), 1)
    if (toExclusive.getTime() <= from.getTime()) {
      throw new AppError('VALIDATION_ERROR', 'Choose a valid date range.')
    }
    const days = dayDiffInclusive(from, toExclusive)
    if (days > 366) {
      throw new AppError('VALIDATION_ERROR', 'Choose a range of 366 days or less.')
    }

    const clauses: string[] = ['s.created_at >= ?', 's.created_at < ?']
    const params: (string | number)[] = [from.toISOString(), toExclusive.toISOString()]

    if (cashierId) {
      clauses.push('s.cashier_id = ?')
      params.push(cashierId)
    }
    if (input.method) {
      clauses.push('s.payment_method = ?')
      params.push(input.method)
    }
    if (input.status && input.status !== 'ALL') {
      clauses.push('s.status = ?')
      params.push(input.status)
    }
    if (input.receiptQuery) {
      clauses.push("s.receipt_no LIKE ? ESCAPE '\\' COLLATE NOCASE")
      params.push(`%${escapeLike(input.receiptQuery)}%`)
    }

    return { where: `WHERE ${clauses.join(' AND ')}`, params }
  }

  private voidFromRow(row: SaleRecordRow): ReceiptVoid | null {
    if (row.status !== 'VOIDED') return null
    return {
      reason: row.void_reason ?? '',
      byName: row.voided_by_name ?? 'Unknown',
      at: row.voided_at ?? '',
    }
  }

  private receiptFromRow(row: SaleRecordRow, items: readonly SaleDetailItem[]): ReceiptDTO {
    const profile = this.settings.storeProfile()
    const method = row.payment_method as PaymentMethod
    const receiptItems: ReceiptItem[] = items.map((item) => ({
      name: item.name,
      sku: item.sku,
      quantity: item.quantity,
      unitPriceCentavos: item.unitPriceCentavos,
      lineTotalCentavos: item.lineTotalCentavos,
    }))

    return {
      store: {
        name: profile.name,
        address: profile.address,
        contact: profile.contact,
        tin: profile.tin,
        // Logo rendering is deferred to Settings (M8).
        logoDataUrl: null,
      },
      receiptNo: row.receipt_no,
      status: receiptStatusFromSale(row.status as SaleStatus),
      createdAt: row.created_at,
      cashierName: row.cashier_name,
      payment: {
        method,
        methodLabel: PAYMENT_METHOD_LABELS[method],
        amountTenderedCentavos:
          row.amount_tendered_centavos === null ? null : Number(row.amount_tendered_centavos),
        changeCentavos: row.change_centavos === null ? null : Number(row.change_centavos),
        reference: row.payment_reference,
      },
      items: receiptItems,
      totals: {
        subtotalCentavos: Number(row.subtotal_centavos),
        discountCentavos: Number(row.discount_centavos),
        discountLabel: discountLabel({
          type: row.discount_type as DiscountType,
          value: Number(row.discount_value),
        }),
        taxCentavos: Number(row.tax_centavos),
        taxRateBp: Number(row.tax_rate_bp),
        taxInclusive: Number(row.tax_inclusive) === 1,
        totalCentavos: Number(row.total_centavos),
      },
      void: this.voidFromRow(row),
      footer: profile.receiptFooter,
    }
  }

  finalize(input: SaleFinalizeInput, actor: SaleActor): FinalizeSaleResult {
    try {
      return withTransaction(this.db, () => this.finalizeInTransaction(input, actor))
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError(
        'DB_ERROR',
        'The sale was not saved. Nothing was charged or deducted.',
      )
    }
  }

  private taxConfig(): TaxConfig {
    return {
      enabled: this.settings.getBoolean(SETTING_KEYS.taxEnabled),
      rateBp: this.settings.getInt(SETTING_KEYS.taxRateBp, 1200),
      inclusive: this.settings.getBoolean(SETTING_KEYS.taxInclusive),
    }
  }

  private finalizeInTransaction(
    input: SaleFinalizeInput,
    actor: SaleActor,
  ): FinalizeSaleResult {
    const tax = this.taxConfig()
    const discount: DiscountConfig = {
      type: input.discount.type,
      value: input.discount.value,
    }

    // 1. Reload every product; missing or archived rows make the cart stale.
    const placeholders = input.items.map(() => '?').join(', ')
    const rows = this.db
      .prepare(
        `SELECT id, sku, name, price_centavos, track_inventory, stock_qty, is_active
           FROM products
          WHERE id IN (${placeholders})`,
      )
      .all<SaleProductRow>(...input.items.map((item) => item.productId))
    const byId = new Map(rows.map((row) => [row.id, row]))

    for (const item of input.items) {
      const row = byId.get(item.productId)
      if (!row || Number(row.is_active) !== 1) {
        throw new AppError('CART_STALE', CART_STALE_MESSAGE)
      }
    }

    // 2. Canonical pricing from server-side snapshots.
    const pricedLines: PricedLine[] = input.items.map((item) => {
      const row = byId.get(item.productId) as SaleProductRow
      return { unitPriceCentavos: Number(row.price_centavos), quantity: item.quantity }
    })
    const totals = computeCartTotals(pricedLines, discount, tax)

    if (discount.type === 'FIXED' && discount.value > totals.subtotalCentavos) {
      const message = 'The discount cannot exceed the subtotal.'
      throw new AppError('VALIDATION_ERROR', message, { 'discount.value': message })
    }

    // 3. The client's totals are only a staleness token.
    const expected = input.expected
    if (
      expected.subtotalCentavos !== totals.subtotalCentavos ||
      expected.discountCentavos !== totals.discountCentavos ||
      expected.taxCentavos !== totals.taxCentavos ||
      expected.totalCentavos !== totals.totalCentavos
    ) {
      throw new AppError('CART_STALE', CART_STALE_MESSAGE)
    }

    // 4. Stock re-check; nothing is written when any line is short.
    for (const item of input.items) {
      const row = byId.get(item.productId) as SaleProductRow
      if (Number(row.track_inventory) !== 1) continue
      const available = Number(row.stock_qty)
      if (item.quantity > available) {
        const message =
          available <= 0
            ? `${row.name} is out of stock.`
            : `Only ${available} of ${row.name} left in stock.`
        throw new AppError('INSUFFICIENT_STOCK', message, { [item.productId]: message })
      }
    }

    // 5. Cashier discount cap (Manager/Admin are unlimited).
    if (actor.role === 'CASHIER') {
      const cap = this.settings.getInt(SETTING_KEYS.maxCashierDiscountPercent, 10)
      if (exceedsDiscountCap(totals.discountCentavos, totals.subtotalCentavos, cap)) {
        throw new AppError('DISCOUNT_LIMIT', `Discounts above ${cap}% need a manager.`)
      }
    }

    // 6. Payment validation and change.
    let amountTendered: number | null = null
    let changeCentavos: number | null = null
    let reference: string | null = null
    if (input.payment.method === 'CASH') {
      const tendered = input.payment.amountTenderedCentavos ?? 0
      if (tendered < totals.totalCentavos) {
        const message = cashShortfallMessage(totals.totalCentavos, tendered)
        throw new AppError('VALIDATION_ERROR', message, {
          'payment.amountTenderedCentavos': message,
        })
      }
      amountTendered = tendered
      changeCentavos = tendered - totals.totalCentavos
    } else {
      reference = normalizePaymentReference(input.payment.reference)
    }

    const itemCount = input.items.reduce((total, item) => total + item.quantity, 0)
    if (itemCount < 1) {
      const message = 'Add at least one product.'
      throw new AppError('VALIDATION_ERROR', message, { items: message })
    }

    // 7. Receipt number allocation inside the same transaction.
    const dayKey = receiptDayKey(new Date())
    this.db
      .prepare('INSERT OR IGNORE INTO receipt_sequences (day, last_seq) VALUES (?, 0)')
      .run(dayKey)
    this.db
      .prepare('UPDATE receipt_sequences SET last_seq = last_seq + 1 WHERE day = ?')
      .run(dayKey)
    const sequenceRow = this.db
      .prepare('SELECT last_seq FROM receipt_sequences WHERE day = ?')
      .get<{ last_seq: number }>(dayKey)
    const sequence = Number(sequenceRow?.last_seq ?? 0)
    if (sequence <= 0) {
      throw new AppError('DB_ERROR', 'The sale was not saved. Please try again.')
    }
    const receiptNo = formatReceiptNo(dayKey, sequence)

    const saleId = randomUUID()
    const timestamp = new Date().toISOString()
    const taxRateBp = tax.enabled ? clampRateBp(tax.rateBp) : 0
    const taxInclusive = tax.enabled && tax.inclusive

    // 8. Persist the sale and its immutable line snapshots.
    this.db
      .prepare(
        `INSERT INTO sales
           (id, receipt_no, cashier_id, cashier_name, subtotal_centavos, discount_type,
            discount_value, discount_centavos, tax_rate_bp, tax_inclusive, tax_centavos,
            total_centavos, item_count, payment_method, status, amount_tendered_centavos,
            change_centavos, payment_reference, notes, voided_by, void_reason, voided_at,
            created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, NULL,
                 NULL, NULL, NULL, ?)`,
      )
      .run(
        saleId,
        receiptNo,
        actor.id,
        actor.fullName,
        totals.subtotalCentavos,
        discount.type,
        discount.value,
        totals.discountCentavos,
        taxRateBp,
        taxInclusive ? 1 : 0,
        totals.taxCentavos,
        totals.totalCentavos,
        itemCount,
        input.payment.method,
        amountTendered,
        changeCentavos,
        reference,
        timestamp,
      )

    input.items.forEach((item, index) => {
      const row = byId.get(item.productId) as SaleProductRow
      const unitPrice = Number(row.price_centavos)
      this.db
        .prepare(
          `INSERT INTO sale_items
             (id, sale_id, product_id, product_name, sku, unit_price_centavos,
              quantity, line_total_centavos, position)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          saleId,
          row.id,
          row.name,
          row.sku,
          unitPrice,
          item.quantity,
          unitPrice * item.quantity,
          index + 1,
        )
    })

    // 9. Decrement tracked stock and append one SALE movement per line.
    for (const item of input.items) {
      const row = byId.get(item.productId) as SaleProductRow
      if (Number(row.track_inventory) !== 1) continue
      const before = Number(row.stock_qty)
      const after = before - item.quantity
      this.db
        .prepare('UPDATE products SET stock_qty = ? WHERE id = ?')
        .run(after, row.id)
      this.db
        .prepare(
          `INSERT INTO inventory_movements
             (id, product_id, type, quantity_delta, stock_before, stock_after,
              reason, reference_type, reference_id, user_id, created_at)
           VALUES (?, ?, 'SALE', ?, ?, ?, NULL, 'SALE', ?, ?, ?)`,
        )
        .run(randomUUID(), row.id, -item.quantity, before, after, saleId, actor.id, timestamp)
      row.stock_qty = after
    }

    // 10. Audit in the same transaction.
    this.audit.record({
      userId: actor.id,
      username: actor.username,
      action: 'SALE_CREATED',
      entity: 'sale',
      entityId: saleId,
      details: {
        receiptNo,
        cashierName: actor.fullName,
        itemCount,
        subtotalCentavos: totals.subtotalCentavos,
        discountType: discount.type,
        discountValue: discount.value,
        discountCentavos: totals.discountCentavos,
        taxRateBp,
        taxInclusive,
        taxCentavos: totals.taxCentavos,
        totalCentavos: totals.totalCentavos,
        paymentMethod: input.payment.method,
        amountTenderedCentavos: amountTendered,
        changeCentavos,
        reference,
        lines: input.items.map((item) => {
          const row = byId.get(item.productId) as SaleProductRow
          return {
            productId: row.id,
            sku: row.sku,
            name: row.name,
            unitPriceCentavos: Number(row.price_centavos),
            quantity: item.quantity,
          }
        }),
      },
      createdAt: timestamp,
    })

    return {
      saleId,
      receiptNo,
      subtotalCentavos: totals.subtotalCentavos,
      discountCentavos: totals.discountCentavos,
      taxCentavos: totals.taxCentavos,
      totalCentavos: totals.totalCentavos,
      itemCount,
      changeCentavos,
    }
  }
}
