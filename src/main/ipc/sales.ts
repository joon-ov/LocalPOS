import { AppError } from '../../shared/errors'
import { saleFinalizeInputSchema } from '../../shared/schemas'
import type { SaleFinalizeInput } from '../../shared/schemas'
import type { FinalizeSaleResult, SalesContext, Session } from '../../shared/types'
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

/** Sales channels (architecture §4.2). Any signed-in role may sell. */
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
}
