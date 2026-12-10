import { useState } from 'react'
import { imageUrl } from '@shared/products'
import { cn } from '../lib/cn'

export interface ProductImageProps {
  imagePath: string | null | undefined
  thumbPath?: string | null
  name: string
  className?: string
  /** Uppercase initials fallback when there is no image. */
  rounded?: 'md' | 'lg' | 'full'
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0]?.[0] ?? ''
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : ''
  return `${first}${second}`.toUpperCase()
}

/**
 * Renders an imported product image through the privileged `pos-image://`
 * scheme with a branded placeholder fallback (FR-PROD-09). A missing file or a
 * failed load never breaks the list.
 */
export function ProductImage({
  imagePath,
  thumbPath,
  name,
  className,
  rounded = 'md',
}: ProductImageProps) {
  const source = imageUrl(thumbPath) ?? imageUrl(imagePath)
  const [failedSource, setFailedSource] = useState<string | null>(null)

  const failed = source !== null && failedSource === source
  const radius = rounded === 'full' ? 'rounded-full' : rounded === 'lg' ? 'rounded-lg' : 'rounded-md'

  if (!source || failed) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          'flex items-center justify-center bg-brand-50 font-semibold text-brand-700',
          radius,
          className,
        )}
      >
        <span className="text-sm">{initials(name)}</span>
      </div>
    )
  }

  return (
    <img
      src={source}
      alt=""
      loading="lazy"
      onError={() => setFailedSource(source)}
      className={cn('bg-canvas object-cover', radius, className)}
    />
  )
}
