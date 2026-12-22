/** Public error contract shared by main and renderer (architecture §8). */

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'AUTH_REQUIRED'
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_LOCKED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INSUFFICIENT_STOCK'
  | 'CART_STALE'
  | 'DISCOUNT_LIMIT'
  | 'SALE_ALREADY_VOIDED'
  | 'BACKUP_INVALID'
  | 'IO_ERROR'
  | 'DB_ERROR'
  | 'CANCELLED'
  | 'UPDATE_UNAVAILABLE'
  | 'UPDATE_FAILED'
  | 'INTERNAL_ERROR'

export interface AppErrorPayload {
  code: ErrorCode
  message: string
  fields?: Record<string, string>
  /** Seconds until a lockout expires; drives the login countdown. */
  retryAfterSeconds?: number
  /** Correlation id for the log entry; never contains technical detail in the UI. */
  ref?: string
}

export class AppError extends Error {
  readonly code: ErrorCode
  readonly fields?: Record<string, string>
  readonly retryAfterSeconds?: number

  constructor(
    code: ErrorCode,
    message: string,
    fields?: Record<string, string>,
    retryAfterSeconds?: number
  ) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.fields = fields
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError
}

/** User-facing fallback messages. Spec: errors are human-readable and actionable. */
export const FALLBACK_MESSAGES: Record<ErrorCode, string> = {
  VALIDATION_ERROR: 'Please check the highlighted fields.',
  AUTH_REQUIRED: 'Please sign in again.',
  AUTH_INVALID_CREDENTIALS: 'Incorrect username or password.',
  AUTH_LOCKED: 'Too many attempts. Try again shortly.',
  FORBIDDEN: 'You do not have permission to do that.',
  NOT_FOUND: 'That record could not be found.',
  CONFLICT: 'That change conflicts with existing data.',
  INSUFFICIENT_STOCK: 'There is not enough stock for this sale.',
  CART_STALE: 'Some items changed since they were added. Review the cart.',
  DISCOUNT_LIMIT: 'That discount needs a manager.',
  SALE_ALREADY_VOIDED: 'This sale is already voided.',
  BACKUP_INVALID: 'That backup cannot be restored.',
  IO_ERROR: 'Could not access the file. Please try again.',
  DB_ERROR: 'The action was not saved. Please try again.',
  CANCELLED: 'Cancelled.',
  UPDATE_UNAVAILABLE: 'Updates work only in the installed app.',
  UPDATE_FAILED: 'Could not check for updates. Try again later.',
  INTERNAL_ERROR: 'Something went wrong. The action was not saved.',
}
