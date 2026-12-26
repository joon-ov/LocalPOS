import { AppError } from '../../shared/errors'
import { settingsUpdateInputSchema } from '../../shared/schemas'
import type { SettingsUpdateInput } from '../../shared/schemas'
import type {
  BackupCreateResult,
  DiagnosticsDTO,
  InventoryReconcileResult,
  LogoPickResult,
  RestoreResult,
  SettingsDTO,
} from '../../shared/types'
import { actorFromSession } from '../services/actor'
import type { IpcContext } from './context'
import { registerHandler } from './guard'

export function registerSettingsIpc(context: IpcContext): void {
  registerHandler<void, SettingsDTO>(
    'settings.get',
    context,
    () => context.settings.getTyped(),
    { roles: ['ADMIN'] },
  )

  registerHandler<SettingsUpdateInput, SettingsDTO>(
    'settings.update',
    context,
    (input, ctx, session) => {
      ctx.images.assertLogoReferenceExists(input.store.logoPath)
      const before = ctx.settings.getTyped()
      const after = ctx.settings.updateTyped(input)
      if (before.store.logoPath && before.store.logoPath !== after.store.logoPath) {
        ctx.images.deleteLogoFile()
      }
      ctx.audit.record({
        userId: actorFromSession(session!).id,
        username: actorFromSession(session!).username,
        action: 'SETTINGS_UPDATED',
        entity: 'SETTINGS',
        entityId: 'app',
        details: { before, after },
      })
      return after
    },
    { roles: ['ADMIN'], schema: settingsUpdateInputSchema },
  )

  registerHandler<void, LogoPickResult>(
    'settings.pickLogo',
    context,
    async () => context.pickLogo(),
    { roles: ['ADMIN'] },
  )

  registerHandler<void, BackupCreateResult>(
    'settings.backupCreate',
    context,
    async (_input, _ctx, session) => {
      const dest = await context.pickBackupDestination()
      if (!dest) throw new AppError('CANCELLED', 'Backup cancelled.')
      return context.backup.createBackup(actorFromSession(session!), dest)
    },
    { roles: ['ADMIN'] },
  )

  registerHandler<void, RestoreResult>(
    'settings.restore',
    context,
    async (_input, _ctx, session) => {
      const folder = await context.pickRestoreFolder()
      if (!folder) throw new AppError('CANCELLED', 'Restore cancelled.')
      return context.backup.restoreBackup(folder, actorFromSession(session!))
    },
    { roles: ['ADMIN'] },
  )

  registerHandler<void, DiagnosticsDTO>(
    'settings.diagnostics',
    context,
    () => context.backup.diagnostics(),
    { roles: ['ADMIN'] },
  )

  registerHandler<void, InventoryReconcileResult>(
    'settings.reconcileInventory',
    context,
    () => context.inventory.reconcile(),
    { roles: ['ADMIN'] },
  )
}
