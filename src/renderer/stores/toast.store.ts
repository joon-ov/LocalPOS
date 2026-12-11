import { create } from 'zustand'

export type ToastTone = 'success' | 'info' | 'error'

export interface ToastAction {
  label: string
  onAct: () => void
}

export interface Toast {
  id: string
  tone: ToastTone
  message: string
  action?: ToastAction
}

export interface ToastOptions {
  action?: ToastAction
  /** Undo toasts stay for 5 s; ordinary notices use the default. */
  durationMs?: number
}

interface ToastState {
  toasts: Toast[]
  push: (tone: ToastTone, message: string, options?: ToastOptions) => string
  dismiss: (id: string) => void
}

const TOAST_MS = 4000
export const UNDO_TOAST_MS = 5000

let counter = 0
const timers = new Map<string, ReturnType<typeof setTimeout>>()

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (tone, message, options = {}) => {
    counter += 1
    const id = `toast-${counter}`
    const toast: Toast = {
      id,
      tone,
      message,
      ...(options.action ? { action: options.action } : {}),
    }
    set((state) => ({ toasts: [...state.toasts, toast] }))
    const timer = setTimeout(() => get().dismiss(id), options.durationMs ?? TOAST_MS)
    timers.set(id, timer)
    return id
  },
  dismiss: (id) => {
    const timer = timers.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.delete(id)
    }
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }))
  },
}))

/** Convenience helpers callable outside React. */
export const toast = {
  success: (message: string) => useToastStore.getState().push('success', message),
  info: (message: string) => useToastStore.getState().push('info', message),
  error: (message: string) => useToastStore.getState().push('error', message),
  /** A 5 s toast with an Undo action (FR-SALES-15). */
  undo: (message: string, onUndo: () => void) =>
    useToastStore.getState().push('info', message, {
      action: { label: 'Undo', onAct: onUndo },
      durationMs: UNDO_TOAST_MS,
    }),
}
