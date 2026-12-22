import type { UpdateStatus } from '@shared/types'

/**
 * Renderer-side safety gate for the install action (R-12 VR-UPD-04).
 * Authorization and downloaded-state checks stay in main; this only prevents
 * asking for an install while a sale is still in the cart.
 */
export function installAllowed(status: UpdateStatus | null, cartLines: number): boolean {
  return status?.canInstall === true && cartLines === 0
}
