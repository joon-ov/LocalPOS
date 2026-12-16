import { AppError } from '../../shared/errors'
import type { ReceiptExportResult } from '../../shared/receipt'
import {
  receiptExportInputSchema,
  receiptShowInFolderInputSchema,
  saleExportCsvInputSchema,
  saleFinalizeInputSchema,
  saleGetInputSchema,
  saleListInputSchema,
  saleVoidInputSchema,
} from '../../shared/schemas'
import type {
  ReceiptExportInput,
  ReceiptShowInFolderInput,
  SaleExportCsvInput,
  SaleFinalizeInput,
  SaleGetInput,
  SaleListInput,
  SaleVoidInput,
} from '../../shared/schemas'
import type {
  CashierOption,
  DashboardDTO,
  FinalizeSaleResult,
  OkResult,
  SaleDetail,
  SaleListResult,
  SalesContext,
  Session,
} from '../../shared/types'
import type { SaleActor } from '../services/sale.service'
import type { IpcContext } from './context'
import { registerHandler } from './guard'

function saleActor(session: Session | null): SaleActor {
  if (!session) throw new AppError('AUTH_REQUIRED', 'Please sign in again.')
  return {
    id: session.user.id,
    username: session.user.username,
    fullName: session.user.fullName,
    role: session.user.role,
  }
}

/** Sales and receipt channels (architecture §4.2). Any signed-in role may sell. */
export function registerSalesIpc(context: IpcContext): void {
  registerHandler<void, SalesContext>(
    'sales.context',
    context,
    (_input, ctx, session) => ctx.sales.context(saleActor(session).role),
  )

  registerHandler<SaleFinalizeInput, FinalizeSaleResult>(
    'sales.finalize',
    context,
    (input, ctx, session) => ctx.sales.finalize(input, saleActor(session)),
    { schema: saleFinalizeInputSchema },
  )

  registerHandler<SaleGetInput, SaleDetail>(
    'sales.get',
    context,
    (input, ctx, session) => ctx.sales.get(input.saleId, saleActor(session)),
    { schema: saleGetInputSchema },
  )

  registerHandler<SaleListInput, SaleListResult>(
    'sales.list',
    context,
    (input, ctx, session) => ctx.sales.list(input, saleActor(session)),
    { schema: saleListInputSchema },
  )

  registerHandler<void, CashierOption[]>(
    'sales.cashiers',
    context,
    (_input, ctx, session) => ctx.sales.cashierOptions(saleActor(session)),
  )

  registerHandler<SaleVoidInput, SaleDetail>(
    'sales.void',
    context,
    (input, ctx, session) => ctx.sales.voidSale(input, saleActor(session)),
    { schema: saleVoidInputSchema, roles: ['MANAGER', 'ADMIN'] },
  )

  registerHandler<SaleExportCsvInput, ReceiptExportResult>(
    'sales.exportCsv',
    context,
    (input, ctx, session) => ctx.salesExport.export(input, saleActor(session)),
    { schema: saleExportCsvInputSchema, roles: ['MANAGER', 'ADMIN'] },
  )

  registerHandler<void, DashboardDTO>(
    'sales.dashboard',
    context,
    (_input, ctx, session) => {
      const actor = saleActor(session)
      return ctx.reports.dashboard({ id: actor.id, role: actor.role })
    },
  )

  registerHandler<ReceiptExportInput, ReceiptExportResult>(
    'receipt.export',
    context,
    (input, ctx, session) => ctx.receipts.export(input, saleActor(session)),
    { schema: receiptExportInputSchema },
  )

  registerHandler<ReceiptShowInFolderInput, OkResult>(
    'receipt.showInFolder',
    context,
    (input, ctx) => {
      try {
        return ctx.receipts.showInFolder(input.path)
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'FORBIDDEN') throw error
      }
      try {
        return ctx.salesExport.showInFolder(input.path)
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'FORBIDDEN') throw error
      }
      return ctx.reportExport.showInFolder(input.path)
    },
    { schema: receiptShowInFolderInputSchema },
  )
}
