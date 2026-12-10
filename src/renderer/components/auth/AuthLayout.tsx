import type { ReactNode } from 'react'
import { useAppStore } from '../../stores/app.store'
import { cn } from '../../lib/cn'

/** Centered gradient canvas shared by setup, login and forced password change. */
export function AuthLayout({
  children,
  width = 'max-w-[420px]',
}: {
  children: ReactNode
  width?: string
}) {
  const info = useAppStore((state) => state.info)

  return (
    <div className="flex min-h-full flex-col items-center justify-center bg-gradient-to-br from-brand-900 to-brand-700 px-6 py-10">
      <div className={cn('w-full', width)}>{children}</div>
      <p className="mt-6 text-xs text-white/70">
        {info?.appName ?? 'POS System'}
        {info?.appVersion ? ` · v${info.appVersion}` : ''}
      </p>
    </div>
  )
}
