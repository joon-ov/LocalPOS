import { useToastStore } from '../../stores/toast.store'
import type { ToastTone } from '../../stores/toast.store'
import { cn } from '../../lib/cn'

const TONE_STYLES: Record<ToastTone, string> = {
  success: 'border-success/30 bg-surface text-success',
  info: 'border-info/30 bg-surface text-info',
  error: 'border-danger/30 bg-surface text-danger',
}

export function ToastViewport() {
  const toasts = useToastStore((state) => state.toasts)
  const dismiss = useToastStore((state) => state.dismiss)

  return (
    <div className="pointer-events-none fixed right-5 top-5 z-50 flex w-80 flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'animate-fade-in pointer-events-auto flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm font-medium shadow-card',
            TONE_STYLES[toast.tone],
          )}
        >
          <span>{toast.message}</span>
          <div className="flex shrink-0 items-center gap-2">
            {toast.action ? (
              <button
                type="button"
                onClick={() => {
                  toast.action?.onAct()
                  dismiss(toast.id)
                }}
                className="rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-brand-700 underline-offset-2 hover:bg-brand-50 hover:underline"
              >
                {toast.action.label}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="text-ink-400 hover:text-ink-900"
            >
              ×
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
