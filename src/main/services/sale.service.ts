import { randomUUID } from 'node:crypto'
import { SETTING_KEYS } from '../../shared/constants'
import type { Role } from '../../shared/constants'
import { AppError } from '../../shared/errors'
import { computeCartTotals, exceedsDiscountCap } from '../../shared/pricing'
import type { DiscountConfig, PricedLine, TaxConfig } from '../../shared/pricing'
import {
  formatReceiptNo,
  normalizePaymentReference,
  receiptDayKey,
} from '../../shared/sales'
import type { SaleFinalizeInput } from '../../shared/schemas'
import type { FinalizeSaleResult, SalesContext } from '../../shared/types'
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

const CART_STALE_MESSAGE =
  'Some items changed since they were added. Refresh the cart and try again.'

function clampRateBp(value: number): number {
  return Math.min(Math.max(0, Math.trunc(value)), 10_000)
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
        const message = 'Cash tendered must cover the total.'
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
