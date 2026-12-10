import { useEffect, useState } from 'react'

export const MIN_WIDTH = 1180
export const MIN_HEIGHT = 720

/** The layout never reflows below the supported size (ui-design §3). */
export function MinSizeOverlay() {
  const [tooSmall, setTooSmall] = useState(false)

  useEffect(() => {
    const check = (): void => {
      setTooSmall(window.innerWidth < MIN_WIDTH || window.innerHeight < MIN_HEIGHT)
    }
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  if (!tooSmall) return null

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Window too small"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-brand-950/95 px-8 text-center"
    >
      <div className="max-w-md">
        <p className="text-lg font-semibold text-white">
          This screen needs at least {MIN_WIDTH} × {MIN_HEIGHT}.
        </p>
        <p className="mt-2 text-sm text-white/70">Please enlarge the window.</p>
      </div>
    </div>
  )
}
