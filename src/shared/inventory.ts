/**
 * Inventory domain rules shared by main and the renderer (feature 05).
 * Display helpers and adjustment math here are pure and side-effect free.
 */

import { MAX_STOCK_QUANTITY } from './products'
import type { AdjustmentType, InventoryMovementType } from './constants'

export const MOVEMENT_REASON_MIN_LENGTH = 3
export const MOVEMENT_REASON_MAX_LENGTH = 200
export const MOVEMENT_PAGE_SIZE = 50

/** Options offered by the Adjust modal, in display order (feature 05 §4). */
export const ADJUSTMENT_OPTION_LABELS: Record<AdjustmentType, string> = {
  ADJUSTMENT_IN: 'Add stock',
  ADJUSTMENT_OUT: 'Remove stock',
  CORRECTION: 'Set counted quantity',
}

const ADJUSTMENT_SET = new Set<string>(['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'CORRECTION'])

export function isAdjustmentType(value: unknown): value is AdjustmentType {
  return typeof value === 'string' && ADJUSTMENT_SET.has(value)
}

export function normalizeReason(value: string): string {
  return value.trim()
}

/** VR-INV-03: 3–200 characters after trimming. */
export function reasonError(value: string): string | null {
  const reason = normalizeReason(value)
  if (reason.length < MOVEMENT_REASON_MIN_LENGTH) {
    return 'Enter a reason (at least 3 characters).'
  }
  if (reason.length > MOVEMENT_REASON_MAX_LENGTH) {
    return 'Use at most 200 characters.'
  }
  return null
}

/** FR-INV-07 / VR-INV-02: the exact wording shown when a removal is too large. */
export function outOfStockMessage(currentStock: number): string {
  return `Only ${currentStock} on hand. Enter ${currentStock} or fewer.`
}

/**
 * Validates the quantity the manager typed for an adjustment.
 * IN/OUT require 1–1,000,000; CORRECTION accepts 0–1,000,000.
 */
export function adjustmentQuantityError(
  type: AdjustmentType,
  currentStock: number,
  quantity: number,
): string | null {
  if (!Number.isInteger(quantity)) return 'Enter a whole number.'
  if (quantity < 0) return 'Quantity cannot be negative.'
  if (quantity > MAX_STOCK_QUANTITY) return 'That quantity is too high.'
  if (type !== 'CORRECTION' && quantity < 1) return 'Enter a quantity of at least 1.'
  if (type === 'ADJUSTMENT_OUT' && quantity > currentStock) {
    return outOfStockMessage(currentStock)
  }
  return null
}

/** Signed ledger delta for a valid adjustment. */
export function adjustmentDelta(
  type: AdjustmentType,
  currentStock: number,
  quantity: number,
): number {
  if (type === 'ADJUSTMENT_IN') return quantity
  if (type === 'ADJUSTMENT_OUT') return -quantity
  return quantity - currentStock
}

export interface AdjustmentPreview {
  delta: number
  newStock: number
  error: string | null
}

/** Live preview shown in the modal: current → new, with the signed delta. */
export function previewAdjustment(
  type: AdjustmentType,
  currentStock: number,
  quantity: number,
): AdjustmentPreview {
  const error = adjustmentQuantityError(type, currentStock, quantity)
  if (error) return { delta: 0, newStock: currentStock, error }
  const delta = adjustmentDelta(type, currentStock, quantity)
  return { delta, newStock: currentStock + delta, error: null }
}

/** FR-INV-01 / AC-INV-10: stock value at cost is a simple integer product. */
export function stockValueCentavos(stockQty: number, costCentavos: number): number {
  return stockQty * costCentavos
}

/** `+24`, `−2` (true minus sign) or `0`, with the sign always explicit. */
export function signedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`
  if (delta < 0) return `−${Math.abs(delta)}`
  return '0'
}

export const MOVEMENT_TYPE_LABELS: Record<InventoryMovementType, string> = {
  INITIAL: 'Initial stock',
  SALE: 'Sale',
  VOID_RETURN: 'Void return',
  ADJUSTMENT_IN: 'Stock in',
  ADJUSTMENT_OUT: 'Stock out',
  CORRECTION: 'Correction',
}

const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** Strict `YYYY-MM-DD` check; rejects impossible dates such as 2026-02-31. */
export function isValidDayKey(value: string): boolean {
  const match = DAY_KEY_PATTERN.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

function dayParts(dayKey: string): [number, number, number] {
  const match = DAY_KEY_PATTERN.exec(dayKey)
  if (!match) throw new Error(`Invalid day key: ${dayKey}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/** Local-midnight instant of a calendar day, as an ISO string (UTC storage). */
export function dayKeyStartIso(dayKey: string): string {
  const [year, month, day] = dayParts(dayKey)
  return new Date(year, month - 1, day).toISOString()
}

/** Local midnight of the following day; movement range filters use `< this`. */
export function dayKeyEndExclusiveIso(dayKey: string): string {
  const [year, month, day] = dayParts(dayKey)
  return new Date(year, month - 1, day + 1).toISOString()
}
