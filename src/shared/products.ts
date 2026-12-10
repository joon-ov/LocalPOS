/**
 * Product and category domain rules shared by main and the renderer
 * (feature 04). Display helpers here are pure and side-effect free.
 */

/** Seeded system category (database-design §5). It can never be archived. */
export const UNCATEGORIZED_CATEGORY_ID = '00000000-0000-0000-0000-000000000001'

export const PRODUCT_NAME_MIN_LENGTH = 1
export const PRODUCT_NAME_MAX_LENGTH = 100
export const CATEGORY_NAME_MAX_LENGTH = 60
export const SKU_MAX_LENGTH = 40
export const MAX_STOCK_QUANTITY = 1_000_000
export const LOW_STOCK_THRESHOLD_DEFAULT = 5

/** Image limits from architecture §11 / FR-PROD-09. */
export const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024
export const PRODUCT_IMAGE_MAX_SIDE = 6000
export const PRODUCT_THUMB_SIDE = 300
/** Longest side kept for the re-encoded full image. */
export const PRODUCT_IMAGE_STORED_SIDE = 2000

export const SKU_PATTERN = /^[A-Za-z0-9._-]+$/
// Intentionally matches C0/C1 control characters; used to reject them in names.
// eslint-disable-next-line no-control-regex
export const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/

export type StockState = 'IN_STOCK' | 'LOW' | 'OUT' | 'UNTRACKED'

/**
 * Derived stock badge (feature 04 §7).
 * Untracked products are never OUT/LOW; a tracked product at or below its
 * threshold is LOW, and zero is always OUT.
 */
export function computeStockState(
  tracked: boolean,
  stockQty: number,
  lowStockThreshold: number,
): StockState {
  if (!tracked) return 'UNTRACKED'
  if (stockQty <= 0) return 'OUT'
  if (stockQty <= lowStockThreshold) return 'LOW'
  return 'IN_STOCK'
}

export function normalizeSku(value: string): string {
  return value.trim()
}

export function skuError(value: string): string | null {
  const sku = normalizeSku(value)
  if (sku.length === 0) return 'Enter a SKU.'
  if (sku.length > SKU_MAX_LENGTH) return 'Use at most 40 characters.'
  if (!SKU_PATTERN.test(sku)) return 'Use letters, numbers, dots, underscores or hyphens.'
  return null
}

export function productNameError(value: string): string | null {
  const name = value.trim()
  if (name.length < PRODUCT_NAME_MIN_LENGTH) return 'Enter a product name.'
  if (name.length > PRODUCT_NAME_MAX_LENGTH) return 'Use at most 100 characters.'
  if (CONTROL_CHAR_PATTERN.test(name)) return 'That name contains unsupported characters.'
  return null
}

export function categoryNameError(value: string): string | null {
  const name = value.trim()
  if (name.length === 0) return 'Enter a category name.'
  if (name.length > CATEGORY_NAME_MAX_LENGTH) return 'Use at most 60 characters.'
  if (CONTROL_CHAR_PATTERN.test(name)) return 'That name contains unsupported characters.'
  return null
}

const UUID_SOURCE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

/** Relative paths stored in `products.image_path` / `products.thumb_path`. */
export const PRODUCT_IMAGE_PATH_PATTERN = new RegExp(`^images/products/${UUID_SOURCE}\\.webp$`)
export const PRODUCT_THUMB_PATH_PATTERN = new RegExp(
  `^images/products/thumbs/${UUID_SOURCE}\\.webp$`,
)
const IMAGE_NAME_SOURCE = new RegExp(`^${UUID_SOURCE}\\.webp$`)

export function isProductImagePath(value: string): boolean {
  return PRODUCT_IMAGE_PATH_PATTERN.test(value)
}

export function isProductThumbPath(value: string): boolean {
  return PRODUCT_THUMB_PATH_PATTERN.test(value)
}

/** Extracts the generated file name, or null when the path is not ours. */
export function imageFileName(relativePath: string | null | undefined): string | null {
  if (!relativePath) return null
  const name = relativePath.slice(relativePath.lastIndexOf('/') + 1)
  return IMAGE_NAME_SOURCE.test(name) ? name : null
}

/**
 * Maps a stored relative path to the privileged protocol used by the renderer.
 * `images/products/<uuid>.webp` → `pos-image://product/<uuid>.webp`
 * `images/products/thumbs/<uuid>.webp` → `pos-image://thumb/<uuid>.webp`
 */
export function imageUrl(relativePath: string | null | undefined): string | null {
  const name = imageFileName(relativePath)
  if (!name || !relativePath) return null
  const isThumb = relativePath.includes('/thumbs/')
  return `pos-image://${isThumb ? 'thumb' : 'product'}/${name}`
}
