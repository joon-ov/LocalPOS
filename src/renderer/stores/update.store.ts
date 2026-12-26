import { create } from 'zustand'
import type { UpdateStatus } from '@shared/types'

interface UpdateState {
  status: UpdateStatus | null
  setStatus: (status: UpdateStatus) => void
  clear: () => void
}

/** Last status pushed by main; never used for authorization. */
export const useUpdateStore = create<UpdateState>((set) => ({
  status: null,
  setStatus: (status) => set({ status }),
  clear: () => set({ status: null }),
}))
