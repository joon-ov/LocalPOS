import type { Product } from './types'
import {
  MAX_CART_LINES,
  lineLimitMessage,
  lineQuantityCap,
  parseQuantityInput,
} from './sales'

/**
 * Pure cart reducer shared by the Sales screen and its unit tests
 * (feature 03 §4.3). The store only persists this array in memory.
 */

export interface CartLine {
  productId: string
  name: string
  sku: string
  unitPriceCentavos: number
  quantity: number
  stockAvailable: number
  tracked: boolean
  imagePath: string | null
  thumbPath: string | null
}

export interface CartChange {
  lines: CartLine[]
  /** A user-facing explanation when the change could not be made. */
  message: string | null
}

export interface RemoveResult {
  lines: CartLine[]
  removed: CartLine | null
}

export interface ReconcileResult {
  lines: CartLine[]
  removed: string[]
  clamped: string[]
}

export function productToCartLine(product: Product, quantity: number): CartLine {
  return {
    productId: product.id,
    name: product.name,
    sku: product.sku,
    unitPriceCentavos: product.priceCentavos,
    quantity,
    stockAvailable: product.stockQty,
    tracked: product.trackInventory,
    imagePath: product.imagePath,
    thumbPath: product.thumbPath,
  }
}

function withProductSnapshot(line: CartLine, product: Product): CartLine {
  return {
    ...line,
    name: product.name,
    sku: product.sku,
    unitPriceCentavos: product.priceCentavos,
    stockAvailable: product.stockQty,
    tracked: product.trackInventory,
    imagePath: product.imagePath,
    thumbPath: product.thumbPath,
  }
}

/** Adds one unit, or increments the existing line. Never creates duplicates. */
export function addProduct(lines: readonly CartLine[], product: Product): CartChange {
  const existing = lines.find((line) => line.productId === product.id)
  const cap = lineQuantityCap(product.trackInventory, product.stockQty)

  if (existing) {
    const nextCap = lineQuantityCap(product.trackInventory, product.stockQty)
    if (existing.quantity >= nextCap) {
      return {
        lines: lines as CartLine[],
        message: lineLimitMessage(product.name, product.trackInventory, product.stockQty),
      }
    }
    return {
      lines: lines.map((line) =>
        line.productId === product.id
          ? { ...withProductSnapshot(line, product), quantity: line.quantity + 1 }
          : line,
      ),
      message: null,
    }
  }

  if (cap <= 0) {
    return { lines: lines as CartLine[], message: `${product.name} is out of stock.` }
  }
  if (lines.length >= MAX_CART_LINES) {
    return {
      lines: lines as CartLine[],
      message: `An order can hold at most ${MAX_CART_LINES} different products.`,
    }
  }

  return { lines: [...lines, productToCartLine(product, 1)], message: null }
}

export function incrementLine(lines: readonly CartLine[], productId: string): CartChange {
  const line = lines.find((candidate) => candidate.productId === productId)
  if (!line) return { lines: lines as CartLine[], message: null }

  const cap = lineQuantityCap(line.tracked, line.stockAvailable)
  if (line.quantity >= cap) {
    return {
      lines: lines as CartLine[],
      message: lineLimitMessage(line.name, line.tracked, line.stockAvailable),
    }
  }
  return {
    lines: lines.map((candidate) =>
      candidate.productId === productId
        ? { ...candidate, quantity: candidate.quantity + 1 }
        : candidate,
    ),
    message: null,
  }
}

/** Decrements by one; at quantity 1 it does nothing (removal is explicit). */
export function decrementLine(lines: readonly CartLine[], productId: string): CartChange {
  const line = lines.find((candidate) => candidate.productId === productId)
  if (!line || line.quantity <= 1) return { lines: lines as CartLine[], message: null }
  return {
    lines: lines.map((candidate) =>
      candidate.productId === productId
        ? { ...candidate, quantity: candidate.quantity - 1 }
        : candidate,
    ),
    message: null,
  }
}

/** Sets a typed quantity; invalid input leaves the cart untouched. */
export function setLineQuantity(
  lines: readonly CartLine[],
  productId: string,
  quantity: number,
): CartChange {
  const line = lines.find((candidate) => candidate.productId === productId)
  if (!line) return { lines: lines as CartLine[], message: null }

  const cap = lineQuantityCap(line.tracked, line.stockAvailable)
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    return { lines: lines as CartLine[], message: 'Enter a whole number of at least 1.' }
  }
  if (quantity > cap) {
    return {
      lines: lines as CartLine[],
      message:
        cap <= 0
          ? `${line.name} is out of stock.`
          : `Only ${cap} of ${line.name} in stock.`,
    }
  }
  return {
    lines: lines.map((candidate) =>
      candidate.productId === productId ? { ...candidate, quantity } : candidate,
    ),
    message: null,
  }
}

/** Parses and sets a typed quantity in one step, returning a field error. */
export function commitQuantityText(
  lines: readonly CartLine[],
  productId: string,
  text: string,
): CartChange {
  const value = parseQuantityInput(text)
  if (value === null) {
    return {
      lines: lines as CartLine[],
      message: text.trim() === '' ? 'Enter a quantity.' : 'Enter a whole number.',
    }
  }
  return setLineQuantity(lines, productId, value)
}

export function removeLine(lines: readonly CartLine[], productId: string): RemoveResult {
  const removed = lines.find((line) => line.productId === productId) ?? null
  if (!removed) return { lines: lines as CartLine[], removed: null }
  return { lines: lines.filter((line) => line.productId !== productId), removed }
}

/**
 * Undo support: restores the removed snapshot at its previous quantity only if
 * the product still exists and stock still covers it (FR-SALES-15).
 */
export function restoreLine(lines: readonly CartLine[], snapshot: CartLine): CartChange {
  if (lines.some((line) => line.productId === snapshot.productId)) {
    return { lines: lines as CartLine[], message: null }
  }
  const cap = lineQuantityCap(snapshot.tracked, snapshot.stockAvailable)
  if (snapshot.quantity > cap) {
    return {
      lines: lines as CartLine[],
      message:
        cap <= 0
          ? `${snapshot.name} is out of stock; the line was not restored.`
          : `Only ${cap} of ${snapshot.name} in stock; the line was not restored.`,
    }
  }
  if (lines.length >= MAX_CART_LINES) {
    return {
      lines: lines as CartLine[],
      message: `An order can hold at most ${MAX_CART_LINES} different products.`,
    }
  }
  return { lines: [...lines, snapshot], message: null }
}

/**
 * Refreshes lines against the latest catalog after a sale or a stale-cart
 * rejection: prices and stock update, unavailable products drop out and
 * quantities clamp to the new stock.
 */
export function reconcileLines(
  lines: readonly CartLine[],
  products: readonly Product[],
): ReconcileResult {
  const byId = new Map(products.filter((product) => product.isActive).map((product) => [product.id, product]))
  const removed: string[] = []
  const clamped: string[] = []
  const next: CartLine[] = []

  for (const line of lines) {
    const product = byId.get(line.productId)
    if (!product) {
      removed.push(line.name)
      continue
    }
    const refreshed = withProductSnapshot(line, product)
    const cap = lineQuantityCap(product.trackInventory, product.stockQty)
    if (cap <= 0) {
      removed.push(line.name)
      continue
    }
    if (line.quantity > cap) {
      clamped.push(line.name)
      next.push({ ...refreshed, quantity: cap })
    } else {
      next.push(refreshed)
    }
  }

  return { lines: next, removed, clamped }
}

export function cartItemCount(lines: readonly CartLine[]): number {
  return lines.reduce((total, line) => total + line.quantity, 0)
}
