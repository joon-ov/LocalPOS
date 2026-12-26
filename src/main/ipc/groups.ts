import { AppError } from '../../shared/errors'
import {
  groupCreateInputSchema,
  groupIdInputSchema,
  groupUpdateInputSchema,
  groupsListInputSchema,
  productIdInputSchema,
  variantCreateInputSchema,
  variantUpdateInputSchema,
} from '../../shared/schemas'
import type {
  GroupCreateInput,
  GroupIdInput,
  GroupUpdateInput,
  GroupsListInput,
  ProductIdInput,
  VariantCreateInput,
  VariantUpdateInput,
} from '../../shared/schemas'
import type { OkResult, Product, ProductGroup, Session } from '../../shared/types'
import { actorFromSession } from '../services/actor'
import type { Actor } from '../services/actor'
import type { IpcContext } from './context'
import { registerHandler } from './guard'

const MANAGER_PLUS = ['ADMIN', 'MANAGER'] as const

function actor(session: Session | null): Actor {
  if (!session) throw new AppError('AUTH_REQUIRED', 'Please sign in again.')
  return actorFromSession(session)
}

/** Product group and variant channels (feature 13 §7). */
export function registerGroupsIpc(context: IpcContext): void {
  registerHandler<GroupsListInput, ProductGroup[]>(
    'groups.list',
    context,
    (input, ctx) => ctx.groups.list(input ?? {}),
    { schema: groupsListInputSchema },
  )

  registerHandler<GroupIdInput, ProductGroup>(
    'groups.get',
    context,
    (input, ctx) => ctx.groups.get(input),
    { schema: groupIdInputSchema },
  )

  registerHandler<GroupCreateInput, ProductGroup>(
    'groups.create',
    context,
    (input, ctx, session) => ctx.groups.create(input, actor(session)),
    { schema: groupCreateInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<GroupUpdateInput, ProductGroup>(
    'groups.update',
    context,
    (input, ctx, session) => ctx.groups.update(input, actor(session)),
    { schema: groupUpdateInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<GroupIdInput, ProductGroup>(
    'groups.archive',
    context,
    (input, ctx, session) => ctx.groups.setActive({ id: input.id, active: false }, actor(session)),
    { schema: groupIdInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<GroupIdInput, ProductGroup>(
    'groups.restore',
    context,
    (input, ctx, session) => ctx.groups.setActive({ id: input.id, active: true }, actor(session)),
    { schema: groupIdInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<GroupIdInput, OkResult>(
    'groups.delete',
    context,
    (input, ctx, session) => ctx.groups.delete(input, actor(session)),
    { schema: groupIdInputSchema, roles: ['ADMIN'] },
  )

  registerHandler<VariantCreateInput, Product>(
    'variant.create',
    context,
    (input, ctx, session) => ctx.groups.createVariant(input, actor(session)),
    { schema: variantCreateInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<VariantUpdateInput, Product>(
    'variant.update',
    context,
    (input, ctx, session) => ctx.groups.updateVariant(input, actor(session)),
    { schema: variantUpdateInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<ProductIdInput, Product>(
    'variant.archive',
    context,
    (input, ctx, session) => ctx.groups.setVariantActive({ id: input.id, active: false }, actor(session)),
    { schema: productIdInputSchema, roles: MANAGER_PLUS },
  )

  registerHandler<ProductIdInput, Product>(
    'variant.restore',
    context,
    (input, ctx, session) => ctx.groups.setVariantActive({ id: input.id, active: true }, actor(session)),
    { schema: productIdInputSchema, roles: MANAGER_PLUS },
  )
}
