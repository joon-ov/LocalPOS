/**
 * Money utilities. All monetary values are integer centavos (ADR-003).
 * Never use floating point for currency arithmetic.
 */

export const CURRENCY_SYMBOL = '₱'
export const MAX_MONEY_CENTAVOS = 100_000_000 // ₱1,000,000.00 transaction ceiling

/** Half-up rounding for non-negative rational results. The only rounding point. */
export function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5)
}

/**
 * Parse cashier-entered money into centavos.
 * Accepts: "120", "120.5", "1,234.50", "₱1,234.50".
 * Rules (CR-10): comma is always a thousands separator, period is the decimal separator.
 * Rejects ambiguous input such as "12,5" instead of guessing.
 */
export function parseMoneyToCentavos(input: string): number | null {
  let text = input.trim()
  if (text === '') return null

  // Strip currency symbol and any whitespace inside.
  text = text.replace(/[₱\s]/g, '')

  if (!/^[0-9.,]+$/.test(text)) return null

  const hasComma = text.includes(',')
  const hasDot = text.includes('.')

  if (hasComma && hasDot) {
    // Commas must be valid thousands separators and the dot the decimal point.
    if (!/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(text)) return null
    text = text.replace(/,/g, '')
  } else if (hasComma) {
    // Only commas: either valid thousands groups, or ambiguous -> reject.
    if (!/^\d{1,3}(,\d{3})+$/.test(text)) return null
    text = text.replace(/,/g, '')
  }

  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null

  const [whole = '0', fraction = ''] = text.split('.')
  const centavos = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(centavos)) return null
  return centavos
}

/** Format integer centavos as ₱#,##0.00. */
export function formatCentavos(centavos: number, options?: { symbol?: boolean }): string {
  const symbol = options?.symbol ?? true
  const negative = centavos < 0
  const abs = Math.abs(Math.trunc(centavos))
  const whole = Math.floor(abs / 100)
  const fraction = String(abs % 100).padStart(2, '0')
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const body = `${grouped}.${fraction}`
  return `${negative ? '−' : ''}${symbol ? CURRENCY_SYMBOL : ''}${body}`
}

/** Multiply a centavo amount by a basis-point rate (1200 = 12%). */
export function applyBasisPoints(centavos: number, basisPoints: number): number {
  return roundHalfUp((centavos * basisPoints) / 10_000)
}
