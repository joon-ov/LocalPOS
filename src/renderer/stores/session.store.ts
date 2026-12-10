import { create } from 'zustand'
import type { Session } from '@shared/types'

export type SessionPhase = 'booting' | 'setup' | 'anonymous' | 'authenticated'

interface SessionState {
  phase: SessionPhase
  session: Session | null
  /** Message shown once on the login screen after a forced ending. */
  notice: string | null
  booting: () => void
  requireSetup: () => void
  showLogin: (notice?: string | null) => void
  setSession: (session: Session) => void
  /** Local mirror of a main-process expiry (AUTH_REQUIRED / session.event). */
  expire: (notice: string | null) => void
  clearNotice: () => void
}

export const useSessionStore = create<SessionState>((set) => ({
  phase: 'booting',
  session: null,
  notice: null,
  booting: () => set({ phase: 'booting', session: null }),
  requireSetup: () => set({ phase: 'setup', session: null, notice: null }),
  showLogin: (notice = null) => set({ phase: 'anonymous', session: null, notice }),
  setSession: (session) => set({ phase: 'authenticated', session, notice: null }),
  expire: (notice) => set({ phase: 'anonymous', session: null, notice }),
  clearNotice: () => set({ notice: null }),
}))

/** Cashiers land on Sales; Managers and Admins land on the Dashboard. */
export function landingRoute(session: Session | null): string {
  if (!session) return '/login'
  return session.user.role === 'CASHIER' ? '/sales' : '/'
}
