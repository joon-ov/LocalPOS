import { AppError } from '../../shared/errors'
import { roundHalfUp } from '../../shared/money'
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from '../../shared/constants'
import type { PaymentMethod, Role } from '../../shared/constants'
import {
  DateRangeError,
  enumerateDayBuckets,
  enumerateHourBuckets,
  formatDayBucketLabel,
  formatHourLabel,
  resolveDateRange,
} from '../../shared/date-range'
import type {
  CashierReport,
  CashierReportRow,
  CategoryReport,
  CategoryReportRow,
  DashboardDTO,
  DashboardLowStockItem,
  DashboardRecentSale,
  InventoryReport,
  PaymentReport,
  PaymentReportRow,
  ProductReport,
  ProductReportRow,
  ReportRangeMeta,
  SummaryReport,
  TimePoint,
  TimeSeriesReport,
} from '../../shared/types'
import type {
  ReportRangeInput,
  ReportTimeseriesInput,
  ReportTopProductsInput,
} from '../../shared/schemas'
import type { DatabasePort } from '../db/port'

export interface ReportActor {
  id: string
  role: Role
}

function toMeta(input: ReportRangeInput): ReportRangeMeta {
  try {
    const r = resolveDateRange({ preset: input.preset, from: input.from, to: input.to })
    return {
      fromIso: r.fromIso,
      toIso: r.toIso,
      fromDay: r.fromDay,
      toDay: r.toDay,
      label: r.label,
      bucket: r.bucket,
      dayCount: r.dayCount,
    }
  } catch (error) {
    if (error instanceof DateRangeError) {
      throw new AppError('VALIDATION_ERROR', error.message)
    }
    throw error
  }
}

function avg(gross: number, count: number): number {
  if (count <= 0) return 0
  return roundHalfUp(gross / count)
}

function shareBp(part: number, total: number): number {
  if (total <= 0) return 0
  // Integer basis points, rounded half-up.
  return roundHalfUp((part * 10_000) / total)
}

export class ReportService {
  constructor(private readonly db: DatabasePort) {}

  dashboard(actor: ReportActor): DashboardDTO {
    const range = toMeta({ preset: 'TODAY' })
    const scope = actor.role === 'CASHIER' ? 'SELF' : 'STORE'
    const params: (string | number)[] = [range.fromIso, range.toIso]
    let cashierWhere = ''
    if (scope === 'SELF') {
      cashierWhere = ' AND cashier_id = ?'
      params.push(actor.id)
    }

    const kpi = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(total_centavos), 0) AS gross,
           COUNT(*) AS transactions,
           COALESCE(SUM(item_count), 0) AS items_sold
         FROM sales
        WHERE status = 'COMPLETED'
          AND created_at >= ? AND created_at < ?${cashierWhere}`,
      )
      .get<{ gross: number; transactions: number; items_sold: number }>(...params) ?? {
      gross: 0,
      transactions: 0,
      items_sold: 0,
    }

    const gross = Number(kpi.gross)
    const transactions = Number(kpi.transactions)
    const itemsSold = Number(kpi.items_sold)

    const recent = this.db
      .prepare(
        `SELECT id, receipt_no, created_at, cashier_name, item_count,
                total_centavos, payment_method, status
           FROM sales
          WHERE created_at >= ? AND created_at < ?${cashierWhere}
          ORDER BY created_at DESC, id DESC
          LIMIT 8`,
      )
      .all<{
        id: string
        receipt_no: string
        created_at: string
        cashier_name: string
        item_count: number
        total_centavos: number
        payment_method: string
        status: string
      }>(...params)
      .map<DashboardRecentSale>((row) => ({
        id: row.id,
        receiptNo: row.receipt_no,
        createdAt: row.created_at,
        cashierName: row.cashier_name,
        itemCount: Number(row.item_count),
        totalCentavos: Number(row.total_centavos),
        paymentMethod: row.payment_method as PaymentMethod,
        status: row.status as DashboardRecentSale['status'],
      }))

    const dto: DashboardDTO = {
      scope,
      day: range.fromDay,
      kpis: {
        grossSalesCentavos: gross,
        transactions,
        averageSaleCentavos: avg(gross, transactions),
        itemsSold,
      },
      recent,
    }

    if (scope === 'STORE') {
      const counts = this.db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN stock_qty = 0 THEN 1 ELSE 0 END), 0) AS out_of_stock,
             COALESCE(SUM(CASE WHEN stock_qty > 0 AND stock_qty <= low_stock_threshold THEN 1 ELSE 0 END), 0) AS low_stock
           FROM products
          WHERE track_inventory = 1 AND is_active = 1`,
        )
        .get<{ out_of_stock: number; low_stock: number }>() ?? { out_of_stock: 0, low_stock: 0 }

      const lowStock = this.db
        .prepare(
          `SELECT id, name, sku, stock_qty, low_stock_threshold
             FROM products
            WHERE track_inventory = 1 AND is_active = 1
              AND stock_qty <= low_stock_threshold
            ORDER BY stock_qty ASC, name COLLATE NOCASE ASC
            LIMIT 8`,
        )
        .all<{ id: string; name: string; sku: string; stock_qty: number; low_stock_threshold: number }>()
        .map<DashboardLowStockItem>((row) => ({
          id: row.id,
          name: row.name,
          sku: row.sku,
          stockQty: Number(row.stock_qty),
          threshold: Number(row.low_stock_threshold),
        }))

      dto.counts = { lowStock: Number(counts.low_stock), outOfStock: Number(counts.out_of_stock) }
      dto.lowStock = lowStock
    }

    return dto
  }

  summary(input: ReportRangeInput): SummaryReport {
    const range = toMeta(input)
    const row = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN total_centavos ELSE 0 END), 0) AS gross,
           COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN tax_centavos ELSE 0 END), 0) AS tax,
           COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN discount_centavos ELSE 0 END), 0) AS discount,
           COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN item_count ELSE 0 END), 0) AS items_sold,
           COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS transactions,
           COALESCE(SUM(CASE WHEN status = 'VOIDED' THEN 1 ELSE 0 END), 0) AS void_count,
           COALESCE(SUM(CASE WHEN status = 'VOIDED' THEN total_centavos ELSE 0 END), 0) AS void_value
         FROM sales
        WHERE created_at >= ? AND created_at < ?`,
      )
      .get<{
        gross: number
        tax: number
        discount: number
        items_sold: number
        transactions: number
        void_count: number
        void_value: number
      }>(range.fromIso, range.toIso)

    const gross = Number(row?.gross ?? 0)
    const tax = Number(row?.tax ?? 0)
    const transactions = Number(row?.transactions ?? 0)

    return {
      range,
      grossCentavos: gross,
      netCentavos: gross - tax,
      transactions,
      averageCentavos: avg(gross, transactions),
      itemsSold: Number(row?.items_sold ?? 0),
      discountCentavos: Number(row?.discount ?? 0),
      taxCentavos: tax,
      voidCount: Number(row?.void_count ?? 0),
      voidValueCentavos: Number(row?.void_value ?? 0),
    }
  }

  payments(input: ReportRangeInput): PaymentReport {
    const range = toMeta(input)
    const rows = this.db
      .prepare(
        `SELECT payment_method AS method,
                COUNT(*) AS count,
                COALESCE(SUM(total_centavos), 0) AS total
           FROM sales
          WHERE status = 'COMPLETED'
            AND created_at >= ? AND created_at < ?
          GROUP BY payment_method`,
      )
      .all<{ method: string; count: number; total: number }>(range.fromIso, range.toIso)

    const byMethod = new Map(rows.map((r) => [r.method, r]))
    const gross = rows.reduce((sum, r) => sum + Number(r.total), 0)

    const resultRows: PaymentReportRow[] = PAYMENT_METHODS.map((method) => {
      const found = byMethod.get(method)
      const total = Number(found?.total ?? 0)
      return {
        method,
        label: PAYMENT_METHOD_LABELS[method],
        count: Number(found?.count ?? 0),
        totalCentavos: total,
        shareBp: shareBp(total, gross),
      }
    })

    return { range, rows: resultRows }
  }

  topProducts(input: ReportTopProductsInput): ProductReport {
    const range = toMeta(input)
    const limit = input.limit ?? 10

    const totalRow = this.db
      .prepare(
        `SELECT COALESCE(SUM(si.line_total_centavos), 0) AS gross
           FROM sale_items si
           JOIN sales s ON s.id = si.sale_id
          WHERE s.status = 'COMPLETED'
            AND s.created_at >= ? AND s.created_at < ?`,
      )
      .get<{ gross: number }>(range.fromIso, range.toIso)
    const gross = Number(totalRow?.gross ?? 0)

    const rows = this.db
      .prepare(
        `SELECT si.product_id,
                si.product_name AS name,
                COALESCE(SUM(si.quantity), 0) AS quantity,
                COALESCE(SUM(si.line_total_centavos), 0) AS revenue
           FROM sale_items si
           JOIN sales s ON s.id = si.sale_id
          WHERE s.status = 'COMPLETED'
            AND s.created_at >= ? AND s.created_at < ?
          GROUP BY si.product_id, si.product_name
          ORDER BY quantity DESC, revenue DESC, name COLLATE NOCASE ASC
          LIMIT ?`,
      )
      .all<{ product_id: string; name: string; quantity: number; revenue: number }>(
        range.fromIso,
        range.toIso,
        limit,
      )
      .map<ProductReportRow>((row) => ({
        productId: row.product_id,
        name: row.name,
        quantity: Number(row.quantity),
        revenueCentavos: Number(row.revenue),
        shareBp: shareBp(Number(row.revenue), gross),
      }))

    return { range, rows }
  }

  categories(input: ReportRangeInput): CategoryReport {
    const range = toMeta(input)

    const totalRow = this.db
      .prepare(
        `SELECT COALESCE(SUM(si.line_total_centavos), 0) AS gross
           FROM sale_items si
           JOIN sales s ON s.id = si.sale_id
          WHERE s.status = 'COMPLETED'
            AND s.created_at >= ? AND s.created_at < ?`,
      )
      .get<{ gross: number }>(range.fromIso, range.toIso)
    const gross = Number(totalRow?.gross ?? 0)

    const rows = this.db
      .prepare(
        `SELECT COALESCE(p.category_id, '00000000-0000-0000-0000-000000000001') AS category_id,
                COALESCE(c.name, 'Uncategorized') AS name,
                COALESCE(SUM(si.line_total_centavos), 0) AS revenue
           FROM sale_items si
           JOIN sales s ON s.id = si.sale_id
           LEFT JOIN products p ON p.id = si.product_id
           LEFT JOIN categories c ON c.id = p.category_id
          WHERE s.status = 'COMPLETED'
            AND s.created_at >= ? AND s.created_at < ?
          GROUP BY COALESCE(p.category_id, '00000000-0000-0000-0000-000000000001'), COALESCE(c.name, 'Uncategorized')
          ORDER BY revenue DESC, name COLLATE NOCASE ASC`,
      )
      .all<{ category_id: string; name: string; revenue: number }>(range.fromIso, range.toIso)
      .map<CategoryReportRow>((row) => ({
        categoryId: row.category_id,
        name: row.name,
        revenueCentavos: Number(row.revenue),
        shareBp: shareBp(Number(row.revenue), gross),
      }))

    return { range, rows }
  }

  timeseries(input: ReportTimeseriesInput): TimeSeriesReport {
    const range = toMeta(input)

    if (range.bucket === 'hour') {
      const rows = this.db
        .prepare(
          `SELECT CAST(strftime('%H', created_at, 'localtime') AS INTEGER) AS hour,
                  COALESCE(SUM(total_centavos), 0) AS total,
                  COUNT(*) AS transactions
             FROM sales
            WHERE status = 'COMPLETED'
              AND created_at >= ? AND created_at < ?
            GROUP BY strftime('%H', created_at, 'localtime')`,
        )
        .all<{ hour: number; total: number; transactions: number }>(range.fromIso, range.toIso)
      const byHour = new Map(rows.map((r) => [Number(r.hour), r]))
      const buckets = enumerateHourBuckets(range)
      const result: TimePoint[] = buckets.map((bucketStart) => {
        const hour = bucketStart.getHours()
        const found = byHour.get(hour)
        return {
          bucketStartIso: bucketStart.toISOString(),
          label: formatHourLabel(bucketStart),
          totalCentavos: Number(found?.total ?? 0),
          transactions: Number(found?.transactions ?? 0),
        }
      })
      return { range, rows: result }
    }

    const rows = this.db
      .prepare(
        `SELECT strftime('%Y-%m-%d', created_at, 'localtime') AS day,
                COALESCE(SUM(total_centavos), 0) AS total,
                COUNT(*) AS transactions
           FROM sales
          WHERE status = 'COMPLETED'
            AND created_at >= ? AND created_at < ?
          GROUP BY strftime('%Y-%m-%d', created_at, 'localtime')`,
      )
      .all<{ day: string; total: number; transactions: number }>(range.fromIso, range.toIso)
    const byDay = new Map(rows.map((r) => [r.day, r]))
    const buckets = enumerateDayBuckets(range)
    const result: TimePoint[] = buckets.map((bucketStart) => {
      const key = `${bucketStart.getFullYear()}-${String(bucketStart.getMonth() + 1).padStart(2, '0')}-${String(bucketStart.getDate()).padStart(2, '0')}`
      const found = byDay.get(key)
      return {
        bucketStartIso: bucketStart.toISOString(),
        label: formatDayBucketLabel(bucketStart),
        totalCentavos: Number(found?.total ?? 0),
        transactions: Number(found?.transactions ?? 0),
      }
    })
    return { range, rows: result }
  }

  cashiers(input: ReportRangeInput): CashierReport {
    const range = toMeta(input)

    const salesRows = this.db
      .prepare(
        `SELECT cashier_id,
                cashier_name,
                COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS count,
                COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN total_centavos ELSE 0 END), 0) AS gross,
                COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN item_count ELSE 0 END), 0) AS items_sold,
                COALESCE(SUM(CASE WHEN status = 'VOIDED' THEN 1 ELSE 0 END), 0) AS void_count
           FROM sales
          WHERE created_at >= ? AND created_at < ?
          GROUP BY cashier_id, cashier_name`,
      )
      .all<{
        cashier_id: string
        cashier_name: string
        count: number
        gross: number
        items_sold: number
        void_count: number
      }>(range.fromIso, range.toIso)

    const activeUsers = this.db
      .prepare(`SELECT id, full_name FROM users WHERE is_active = 1 ORDER BY full_name COLLATE NOCASE`)
      .all<{ id: string; full_name: string }>()

    const byId = new Map<string, CashierReportRow>()
    for (const row of salesRows) {
      const gross = Number(row.gross)
      const count = Number(row.count)
      byId.set(row.cashier_id, {
        userId: row.cashier_id,
        name: row.cashier_name,
        count,
        grossCentavos: gross,
        averageCentavos: avg(gross, count),
        itemsSold: Number(row.items_sold),
        voidCount: Number(row.void_count),
      })
    }
    // Include active users with zero sales (OQ-33 / VR-REP-08 proposed).
    for (const user of activeUsers) {
      if (byId.has(user.id)) continue
      byId.set(user.id, {
        userId: user.id,
        name: user.full_name,
        count: 0,
        grossCentavos: 0,
        averageCentavos: 0,
        itemsSold: 0,
        voidCount: 0,
      })
    }

    const rows = Array.from(byId.values()).sort((a, b) => {
      if (b.grossCentavos !== a.grossCentavos) return b.grossCentavos - a.grossCentavos
      if (b.count !== a.count) return b.count - a.count
      return a.name.localeCompare(b.name)
    })

    return { range, rows }
  }

  inventory(): InventoryReport {
    const row = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(cost_centavos * stock_qty), 0) AS stock_value,
           COALESCE(SUM(stock_qty), 0) AS units_on_hand,
           COALESCE(SUM(CASE WHEN stock_qty = 0 THEN 1 ELSE 0 END), 0) AS out_of_stock,
           COALESCE(SUM(CASE WHEN stock_qty > 0 AND stock_qty <= low_stock_threshold THEN 1 ELSE 0 END), 0) AS low_stock
         FROM products
        WHERE track_inventory = 1 AND is_active = 1`,
      )
      .get<{ stock_value: number; units_on_hand: number; out_of_stock: number; low_stock: number }>()

    return {
      stockValueCentavos: Number(row?.stock_value ?? 0),
      unitsOnHand: Number(row?.units_on_hand ?? 0),
      lowStock: Number(row?.low_stock ?? 0),
      outOfStock: Number(row?.out_of_stock ?? 0),
    }
  }
}
