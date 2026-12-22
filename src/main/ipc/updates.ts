import type { OkResult, UpdateStatus } from '../../shared/types'
import type { IpcContext } from './context'
import { registerHandler } from './guard'

/** R-12: every channel is Admin-only; the main-side role check is authoritative. */
export function registerUpdatesIpc(context: IpcContext): void {
  registerHandler<void, UpdateStatus>(
    'updates.status',
    context,
    () => context.updates.get(),
    { roles: ['ADMIN'] },
  )

  registerHandler<void, UpdateStatus>(
    'updates.check',
    context,
    () => context.updates.check(),
    { roles: ['ADMIN'] },
  )

  registerHandler<void, UpdateStatus>(
    'updates.download',
    context,
    () => context.updates.download(),
    { roles: ['ADMIN'] },
  )

  registerHandler<void, OkResult>(
    'updates.install',
    context,
    () => {
      context.updates.install()
      return { ok: true }
    },
    { roles: ['ADMIN'] },
  )

  registerHandler<void, OkResult>(
    'updates.openRelease',
    context,
    async () => {
      await context.updates.openRelease()
      return { ok: true }
    },
    { roles: ['ADMIN'] },
  )
}
