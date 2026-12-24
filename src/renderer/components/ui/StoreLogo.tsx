import { useState } from 'react'
import { storeLogoUrl } from '@shared/branding'
import { cn } from '../../lib/cn'

export interface StoreLogoProps {
  /** Managed relative path from settings, or '' for the default POS mark. */
  logoPath: string | null | undefined
  storeName: string
  /** Size and radius classes, e.g. `h-9 w-9 rounded-lg text-lg`. */
  className?: string
}

/** Built-in `₱` POS mark; restored whenever the custom logo is removed. */
export function DefaultPosLogo({ className }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Default POS logo"
      title="Default POS logo"
      className={cn(
        'flex shrink-0 items-center justify-center bg-brand-700 font-semibold text-white',
        className,
      )}
    >
      <span aria-hidden="true">₱</span>
    </span>
  )
}

/** Renders the uploaded store logo, falling back to the default POS mark. */
export function StoreLogo({ logoPath, storeName, className }: StoreLogoProps) {
  const url = storeLogoUrl(logoPath)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  if (!url || failedUrl === url) return <DefaultPosLogo className={className} />

  return (
    <img
      src={url}
      alt={storeName}
      title={storeName}
      className={cn('shrink-0 object-contain', className)}
      onError={() => setFailedUrl(url)}
    />
  )
}
