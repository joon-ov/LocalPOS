import { AppError } from '../../shared/errors'
import type { ReceiptExportResult } from '../../shared/receipt'
import {
  receiptExportInputSchema,
  receiptShowInFolderInputSchema,
  saleFinalizeInputSchema,
  saleGetInputSchema,
} from '../../shared/schemas'
import type {
  ReceiptExportInput,
  ReceiptShowInFolderInput,
  SaleFinalizeInput,
  SaleGetInput,
} from '../../shared/schemas'
import type {
  FinalizeSaleResult,
  OkResult,
  SaleDetail,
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

  registerHandler<ReceiptExportInput, ReceiptExportResult>(
    'receipt.export',
    context,
    (input, ctx, session) => ctx.receipts.export(input, saleActor(session)),
    { schema: receiptExportInputSchema },
  )

  registerHandler<ReceiptShowInFolderInput, OkResult>(
    'receipt.showInFolder',
    context,
    (input, ctx) => ctx.receipts.showInFolder(input.path),
    { schema: receiptShowInFolderInputSchema },
  )
}
