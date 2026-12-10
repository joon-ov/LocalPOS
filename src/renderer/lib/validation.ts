import type { ZodError, ZodType } from 'zod'

/** Maps Zod issues to stable `field.path` keys the forms display inline. */
export function collectFieldErrors(error: ZodError): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const path = issue.path.length > 0 ? issue.path.map(String).join('.') : '_'
    if (!fields[path]) fields[path] = issue.message
  }
  return fields
}

export function validate<T>(schema: ZodType<T>, input: unknown): Record<string, string> {
  const result = schema.safeParse(input)
  return result.success ? {} : collectFieldErrors(result.error)
}

export function hasErrors(fields: Record<string, string>): boolean {
  return Object.keys(fields).length > 0
}
