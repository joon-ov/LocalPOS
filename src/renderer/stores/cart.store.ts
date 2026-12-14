import { create } from 'zustand'
import type { PaymentMethod } from '@shared/constants'
import { NO_DISCOUNT } from '@shared/pricing'
import type { DiscountConfig, TaxConfig } from '@shared/pricing'
import {
  addProduct,
  cartItemCount,
  commitQuantityText,
  decrementLine,
  incrementLine,
  reconcileLines,
  removeLine,
  restoreLine,
} from '@shared/cart'
import type { CartLine, ReconcileResult } from '@shared/cart'
import type { ReceiptDTO } from '@shared/receipt'
import type { FinalizeSaleResult, Product } from '@shared/types'
import { toast } from './toast.store'

/** Immutable snapshot of a completed sale, used by the receipt preview. */
export interface CompletedSale {
  result: FinalizeSaleResult
  /** Stored receipt projection (snapshots + current store header/footer). */
  receipt: ReceiptDTO
  paymentMethod: PaymentMethod
  amountTenderedCentavos: number | null
  reference: string | null
  lines: CartLine[]
  discount: DiscountConfig
  tax: TaxConfig
  cashierName: string
  createdAt: string
}

interface CartState {
  lines: CartLine[]
  discount: DiscountConfig
  /** Last completed sale; kept until the next product is added (OQ-15). */
  lastSale: CompletedSale | null
  add: (product: Product) => void
  increment: (productId: string) => void
  decrement: (productId: string) => void
  /** Returns a field message when the typed quantity was rejected. */
  setQuantityText: (productId: string, text: string) => string | null
  remove: (productId: string) => CartLine | null
  restore: (line: CartLine) => void
  clear: () => void
  setDiscount: (discount: DiscountConfig) => void
  reconcileWith: (products: readonly Product[]) => ReconcileResult
  completeSale: (sale: CompletedSale) => void
}

/**
 * In-memory cart (FR-SALES-19). Never persisted: a renderer reload or a
 * session ending discards it. Prices and stock are only a local snapshot; the
 * main process recomputes everything before writing a sale.
 */
export const useCartStore = create<CartState>((set, get) => ({
  lines: [],
  discount: NO_DISCOUNT,
  lastSale: null,

  add: (product) => {
    const result = addProduct(get().lines, product)
    if (result.message) {
      toast.info(result.message)
      return
    }
    set({ lines: result.lines, lastSale: null })
  },

  increment: (productId) => {
    const result = incrementLine(get().lines, productId)
    if (result.message) toast.info(result.message)
    if (result.lines !== get().lines) set({ lines: result.lines, lastSale: null })
  },

  decrement: (productId) => {
    const result = decrementLine(get().lines, productId)
    if (result.lines !== get().lines) set({ lines: result.lines, lastSale: null })
  },

  setQuantityText: (productId, text) => {
    const result = commitQuantityText(get().lines, productId, text)
    if (result.message) return result.message
    set({ lines: result.lines, lastSale: null })
    return null
  },

  remove: (productId) => {
    const result = removeLine(get().lines, productId)
    if (!result.removed) return null
    set({ lines: result.lines, lastSale: null })
    return result.removed
  },

  restore: (line) => {
    const result = restoreLine(get().lines, line)
    if (result.message) {
      toast.error(result.message)
      return
    }
    set({ lines: result.lines, lastSale: null })
  },

  clear: () => set({ lines: [], discount: NO_DISCOUNT, lastSale: null }),

  setDiscount: (discount) => set({ discount }),

  reconcileWith: (products) => {
    const result = reconcileLines(get().lines, products)
    set({ lines: result.lines })
    return result
  },

  completeSale: (sale) => set({ lines: [], discount: NO_DISCOUNT, lastSale: sale }),
}))

/** Total units in the cart, used by the nav guard and panel headers. */
export function cartCount(lines: readonly CartLine[]): number {
  return cartItemCount(lines)
}
