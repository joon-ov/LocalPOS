import type { IpcContext } from './context'
import { registerHandler } from './guard'
import {
  userCreateInputSchema,
  userListInputSchema,
  userResetPasswordInputSchema,
  userSetActiveInputSchema,
  userUpdateInputSchema,
} from '../../shared/schemas'
import type {
  UserCreateInput,
  UserListInput,
  UserResetPasswordInput,
  UserSetActiveInput,
  UserUpdateInput,
} from '../../shared/schemas'
import type { PasswordResetResult, UserCreateResult, UserListItem } from '../../shared/types'
import { actorFromSession } from '../services/actor'

export function registerUsersIpc(context: IpcContext): void {
  registerHandler<UserListInput, UserListItem[]>(
    'users.list',
    context,
    (input) => context.users.list(input),
    { roles: ['ADMIN'], schema: userListInputSchema },
  )

  registerHandler<UserCreateInput, UserCreateResult>(
    'users.create',
    context,
    (input, _ctx, session) => context.users.create(input, actorFromSession(session!)),
    { roles: ['ADMIN'], schema: userCreateInputSchema },
  )

  registerHandler<UserUpdateInput, UserListItem>(
    'users.update',
    context,
    (input, _ctx, session) => context.users.update(input, actorFromSession(session!)),
    { roles: ['ADMIN'], schema: userUpdateInputSchema },
  )

  registerHandler<UserResetPasswordInput, PasswordResetResult>(
    'users.resetPassword',
    context,
    (input, _ctx, session) => context.users.resetPassword(input, actorFromSession(session!)),
    { roles: ['ADMIN'], schema: userResetPasswordInputSchema },
  )

  registerHandler<UserSetActiveInput, UserListItem>(
    'users.setActive',
    context,
    (input, _ctx, session) => context.users.setActive(input, actorFromSession(session!)),
    { roles: ['ADMIN'], schema: userSetActiveInputSchema },
  )
}
