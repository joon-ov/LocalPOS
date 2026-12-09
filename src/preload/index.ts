import { contextBridge, ipcRenderer } from 'electron'
import type { AppInfo, OnboardingStatus, PosApi, Result } from '../shared/types'

/**
 * The only bridge to the main process (architecture §2).
 * One function per IPC channel; no logic beyond marshalling.
 */
const api: PosApi = {
  appInfo: (): Promise<Result<AppInfo>> => ipcRenderer.invoke('app.info'),
  onboardingStatus: (): Promise<Result<OnboardingStatus>> =>
    ipcRenderer.invoke('onboarding.status'),
}

contextBridge.exposeInMainWorld('pos', Object.freeze(api))
