import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppInfo,
  OkResult,
  OnboardingStatus,
  PosApi,
  Result,
  Session,
  SessionEvent,
} from '../shared/types'
import type { ChangePasswordInput, LoginInput, SetupInput } from '../shared/schemas'

/**
 * The only bridge to the main process (architecture §2).
 * One function per IPC channel; no logic beyond marshalling.
 * The renderer never receives the raw IPC event object.
 */
const api: PosApi = {
  appInfo: (): Promise<Result<AppInfo>> => ipcRenderer.invoke('app.info'),
  onboardingStatus: (): Promise<Result<OnboardingStatus>> =>
    ipcRenderer.invoke('onboarding.status'),
  createAdmin: (input: SetupInput): Promise<Result<Session>> =>
    ipcRenderer.invoke('onboarding.createAdmin', input),
  login: (input: LoginInput): Promise<Result<Session>> => ipcRenderer.invoke('auth.login', input),
  logout: (): Promise<Result<OkResult>> => ipcRenderer.invoke('auth.logout'),
  session: (): Promise<Result<Session | null>> => ipcRenderer.invoke('auth.session'),
  changePassword: (input: ChangePasswordInput): Promise<Result<Session>> =>
    ipcRenderer.invoke('auth.changePassword', input),
  lock: (): Promise<Result<OkResult>> => ipcRenderer.invoke('auth.lock'),
  onSessionEvent: (handler: (event: SessionEvent) => void): (() => void) => {
    const listener = (_event: unknown, payload: SessionEvent): void => handler(payload)
    ipcRenderer.on('session.event', listener)
    return () => {
      ipcRenderer.removeListener('session.event', listener)
    }
  },
}

contextBridge.exposeInMainWorld('pos', Object.freeze(api))
