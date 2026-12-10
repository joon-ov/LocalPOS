import { create } from 'zustand'
import type { AppInfo } from '@shared/types'

interface AppState {
  info: AppInfo | null
  setInfo: (info: AppInfo) => void
  /** Keep the store name fresh after setup or settings changes. */
  setStoreName: (name: string) => void
}

export const useAppStore = create<AppState>((set) => ({
  info: null,
  setInfo: (info) => set({ info }),
  setStoreName: (name) =>
    set((state) => (state.info ? { info: { ...state.info, storeName: name } } : state)),
}))
