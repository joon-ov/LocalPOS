/**
 * Store logo / branding rules shared by main and the renderer
 * (feature 11 §4.1, architecture §11).
 */

export const IMAGE_SCHEME = 'pos-image'

/** Branding lives in its own folder, separate from product images. */
export const BRANDING_DIR = 'images/branding'
export const STORE_LOGO_FILE = 'logo.webp'
export const STORE_LOGO_PATH = `${BRANDING_DIR}/${STORE_LOGO_FILE}`
export const STORE_LOGO_PATH_PATTERN = /^images\/branding\/logo\.webp$/

/** Logo limits from feature 11 §6 and §9. */
export const STORE_LOGO_MAX_BYTES = 2 * 1024 * 1024
export const STORE_LOGO_MAX_SIDE = 4000
export const STORE_LOGO_ERROR = 'Use a PNG, JPG or WebP under 2 MB.'

/** True only for the managed relative path this app writes. */
export function isStoreLogoPath(value: string | null | undefined): boolean {
  return typeof value === 'string' && STORE_LOGO_PATH_PATTERN.test(value)
}

/** Maps the managed relative path to the privileged renderer image URL. */
export function storeLogoUrl(logoPath: string | null | undefined): string | null {
  return isStoreLogoPath(logoPath) ? `${IMAGE_SCHEME}://branding/${STORE_LOGO_FILE}` : null
}
