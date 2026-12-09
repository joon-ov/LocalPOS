import { randomUUID } from 'node:crypto'
import { ZodError } from 'zod'
import { AppError, FALLBACK_MESSAGES } from '../../shared/errors'
import type { AppErrorPayload } from '../../shared/errors'
import type { Result } from '../../shared/types'

/** Uniform IPC envelope (architecture §4.1). Nothing throws across the boundary. */

export function ok<T>(data: T): Result<T> {
  return { ok: true, data }
}

export function fail(error: AppErrorPayload): Result<never> {
  return { ok: false, error }
}

function zodFields(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const path = issue.path.length > 0 ? issue.path.map(String).join('.') : '_'
    if (!fields[path]) fields[path] = issue.message
  }
  return fields
}

export function toPublicError(error: unknown): AppErrorPayload {
  if (error instanceof AppError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.fields ? { fields: error.fields } : {}),
    }
  }

  if (error instanceof ZodError) {
    return {
      code: 'VALIDATION_ERROR',
      message: FALLBACK_MESSAGES.VALIDATION_ERROR,
      fields: zodFields(error),
    }
  }

  return {
    code: 'INTERNAL_ERROR',
    message: FALLBACK_MESSAGES.INTERNAL_ERROR,
    ref: randomUUID().slice(0, 8),
  }
}

/** True for AppError/ZodError (expected); used to decide log severity. */
export function isExpectedError(error: unknown): boolean {
  return error instanceof AppError || error instanceof ZodError
}
