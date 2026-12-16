import {
  reportExportInputSchema,
  reportRangeInputSchema,
  reportTimeseriesInputSchema,
  reportTopProductsInputSchema,
} from '../../shared/schemas'
import type {
  ReportExportInput,
  ReportRangeInput,
  ReportTimeseriesInput,
  ReportTopProductsInput,
} from '../../shared/schemas'
import type { ReceiptExportResult } from '../../shared/receipt'
import type {
  CashierReport,
  CategoryReport,
  InventoryReport,
  PaymentReport,
  ProductReport,
  SummaryReport,
  TimeSeriesReport,
} from '../../shared/types'
import type { IpcContext } from './context'
import { registerHandler } from './guard'

const REPORT_ROLES = ['MANAGER', 'ADMIN'] as const

export function registerReportIpc(context: IpcContext): void {
  registerHandler<ReportRangeInput, SummaryReport>(
    'reports.summary',
    context,
    (input, ctx) => ctx.reports.summary(input),
    { schema: reportRangeInputSchema, roles: [...REPORT_ROLES] },
  )

  registerHandler<ReportRangeInput, PaymentReport>(
    'reports.payments',
    context,
    (input, ctx) => ctx.reports.payments(input),
    { schema: reportRangeInputSchema, roles: [...REPORT_ROLES] },
  )

  registerHandler<ReportTopProductsInput, ProductReport>(
    'reports.topProducts',
    context,
    (input, ctx) => ctx.reports.topProducts(input),
    { schema: reportTopProductsInputSchema, roles: [...REPORT_ROLES] },
  )

  registerHandler<ReportRangeInput, CategoryReport>(
    'reports.categories',
    context,
    (input, ctx) => ctx.reports.categories(input),
    { schema: reportRangeInputSchema, roles: [...REPORT_ROLES] },
  )

  registerHandler<ReportTimeseriesInput, TimeSeriesReport>(
    'reports.timeseries',
    context,
    (input, ctx) => ctx.reports.timeseries(input),
    { schema: reportTimeseriesInputSchema, roles: [...REPORT_ROLES] },
  )

  registerHandler<ReportRangeInput, CashierReport>(
    'reports.cashiers',
    context,
    (input, ctx) => ctx.reports.cashiers(input),
    { schema: reportRangeInputSchema, roles: [...REPORT_ROLES] },
  )

  registerHandler<void, InventoryReport>(
    'reports.inventory',
    context,
    (_input, ctx) => ctx.reports.inventory(),
    { roles: [...REPORT_ROLES] },
  )

  registerHandler<ReportExportInput, ReceiptExportResult>(
    'reports.export',
    context,
    (input, ctx) => ctx.reportExport.export(input),
    { schema: reportExportInputSchema, roles: [...REPORT_ROLES] },
  )
}
