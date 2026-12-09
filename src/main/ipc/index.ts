import { sqliteVersion } from '../db/connection'
import { getSchemaVersion } from '../db/migrate'
import { SETTING_KEYS } from '../../shared/constants'
import type { AppInfo, OnboardingStatus } from '../../shared/types'
import type { IpcContext } from './context'
import { registerHandler } from './guard'

/**
 * M0 channels only. Everything else lands with its milestone:
 * `auth.*` and `onboarding.createAdmin` in M1, domain channels in M2+.
 */
export function registerIpc(context: IpcContext): void {
  registerHandler<void, AppInfo>('app.info', context, (_input, ctx) => ({
    appName: 'POS System',
    appVersion: ctx.appVersion,
    schemaVersion: getSchemaVersion(ctx.db),
    sqliteVersion: sqliteVersion(ctx.db),
    dbPath: ctx.dbPath,
    platform: ctx.platform,
    isPackaged: ctx.isPackaged,
    storeName: ctx.settings.get(SETTING_KEYS.storeName),
  }))

  registerHandler<void, OnboardingStatus>('onboarding.status', context, (_input, ctx) => {
    const row = ctx.db
      .prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN' AND is_active = 1")
      .get<{ total: number }>()
    return { needsSetup: Number(row?.total ?? 0) === 0 }
  })
}
