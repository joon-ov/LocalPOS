import { AppError } from '../../shared/errors'
import {
  inventoryAdjustInputSchema,
  inventoryListInputSchema,
  inventoryMovementsInputSchema,
} from '../../shared/schemas'
import type {
  InventoryAdjustInput,
  InventoryListInput,
  InventoryMovementsInput,
} from '../../shared/schemas'
import type {
  AdjustStockResult,
  InventoryListResult,
  InventoryMovementPage,
  InventoryReconcileResult,
  Session,
} from '../../shared/types'
import { actorFromSession } from '../services/actor'
import type { Actor } from '../services/actor'
import type { IpcContext } from './context'
import { registerHandler } from './guard'

const MANAGER_PLUS = ['ADMIN', 'MANAGER'] as const

function actor(session: Session | null): Actor {
  if (!session) throw new AppError('AUTH_REQUIRED', 'Please sign in again.')
  return actorFromSession(session)
}

/** Inventory channels (architecture §4.2). Cashiers have neither capability. */
export function registerInventoryIpc(context: IpcContext): void {
  registerHandler<InventoryListInput, InventoryListResult>(
    'inventory.list',
    context,
    (input, ctx) => ctx.inventory.list(input ?? {}),
    { schema: inventoryListInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<InventoryMovementsInput, InventoryMovementPage>(
    'inventory.movements',
    context,
    (input, ctx) => ctx.inventory.movements(input),
    { schema: inventoryMovementsInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<InventoryAdjustInput, AdjustStockResult>(
    'inventory.adjust',
    context,
    (input, ctx, session) => ctx.inventory.adjust(input, actor(session)),
    { schema: inventoryAdjustInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<void, InventoryReconcileResult>(
    'inventory.reconcile',
    context,
    (_input, ctx) => ctx.inventory.reconcile(),
    { roles: ['ADMIN'] },
  )
}
