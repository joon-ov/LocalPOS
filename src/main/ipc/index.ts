import { sqliteVersion } from '../db/connection'
import { getSchemaVersion } from '../db/migrate'
import { SETTING_KEYS } from '../../shared/constants'
import { changePasswordInputSchema, loginInputSchema, setupInputSchema } from '../../shared/schemas'
import type { ChangePasswordInput, LoginInput, SetupInput } from '../../shared/schemas'
import type { AppInfo, OkResult, OnboardingStatus, Session } from '../../shared/types'
import type { IpcContext } from './context'
import { registerCatalogIpc } from './catalog'
import { registerGroupsIpc } from './groups'
import { registerInventoryIpc } from './inventory'
import { registerReportIpc } from './reports'
import { registerSalesIpc } from './sales'
import { registerSettingsIpc } from './settings'
import { registerUpdatesIpc } from './updates'
import { registerUsersIpc } from './users'
import { registerHandler } from './guard'

/**
 * Router for the implemented channels. Later milestones add their own domain
 * files next to this one.
 */
export function registerIpc(context: IpcContext): void {
  registerCatalogIpc(context)
  registerGroupsIpc(context)
  registerInventoryIpc(context)
  registerSalesIpc(context)
  registerReportIpc(context)
  registerUsersIpc(context)
  registerSettingsIpc(context)
  registerUpdatesIpc(context)

  registerHandler<void, AppInfo>(
    'app.info',
    context,
    (_input, ctx) => ({
      appName: 'POS System',
      appVersion: ctx.appVersion,
      schemaVersion: getSchemaVersion(ctx.db),
      sqliteVersion: sqliteVersion(ctx.db),
      dbPath: ctx.dbPath,
      platform: ctx.platform,
      isPackaged: ctx.isPackaged,
      storeName: ctx.settings.get(SETTING_KEYS.storeName),
      storeLogoPath: ctx.settings.get(SETTING_KEYS.storeLogoPath)
    }),
    { public: true }
  )

  registerHandler<void, OnboardingStatus>(
    'onboarding.status',
    context,
    (_input, ctx) => ({ needsSetup: ctx.auth.isSetupRequired() }),
    { public: true }
  )

  registerHandler<SetupInput, Session>(
    'onboarding.createAdmin',
    context,
    (input, ctx) => ctx.auth.createAdmin(input),
    { schema: setupInputSchema, public: true }
  )

  registerHandler<LoginInput, Session>(
    'auth.login',
    context,
    (input, ctx) => ctx.auth.login(input),
    { schema: loginInputSchema, public: true }
  )

  registerHandler<void, Session | null>('auth.session', context, (_input, ctx) => ctx.sessions.get(), {
    public: true
  })

  registerHandler<void, OkResult>(
    'auth.logout',
    context,
    (_input, ctx, session) => {
      if (session) {
        ctx.audit.record({
          userId: session.user.id,
          username: session.user.username,
          action: 'LOGOUT'
        })
      }
      ctx.sessions.clear()
      return { ok: true }
    },
    { allowDuringPasswordChange: true }
  )

  registerHandler<void, OkResult>(
    'auth.lock',
    context,
    (_input, ctx, session) => {
      if (session) {
        ctx.audit.record({
          userId: session.user.id,
          username: session.user.username,
          action: 'SESSION_LOCKED'
        })
      }
      ctx.sessions.clear()
      return { ok: true }
    },
    { allowDuringPasswordChange: true }
  )

  registerHandler<ChangePasswordInput, Session>(
    'auth.changePassword',
    context,
    (input, ctx) => ctx.auth.changePassword(input),
    { schema: changePasswordInputSchema, allowDuringPasswordChange: true }
  )
}
