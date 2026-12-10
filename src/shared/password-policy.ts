import { PASSWORD_MAX_LENGTH } from './schemas'

/**
 * Password policy (feature 01 §6, OQ-08 approved): length-first, no symbol or
 * case requirements. Rejected: username, store name, current password, and a
 * small common-password denylist.
 *
 * Pure and shared so the renderer can validate inline and the main process can
 * enforce the same rule.
 */
export const PASSWORD_DENYLIST: readonly string[] = [
  'password',
  'password1',
  'password123',
  '12345678',
  '123456789',
  'qwerty123',
  'qwertyuiop',
  'admin123',
  'letmein',
  'welcome',
  'changeme',
  'iloveyou',
  'store123',
  'pos12345'
]

export interface PasswordPolicyContext {
  minLength: number
  username?: string
  storeName?: string
  currentPassword?: string
}

/** Returns a human-readable message, or null when the password is acceptable. */
export function validateNewPassword(password: string, context: PasswordPolicyContext): string | null {
  if (password.length < context.minLength) {
    return `Use at least ${context.minLength} characters.`
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Use at most ${PASSWORD_MAX_LENGTH} characters.`
  }

  const lower = password.toLowerCase()

  const username = context.username?.trim().toLowerCase()
  if (username && lower === username) {
    return 'The password cannot be the username.'
  }

  const storeName = context.storeName?.trim().toLowerCase()
  if (storeName && storeName.length >= 3 && lower === storeName) {
    return 'The password cannot be the store name.'
  }

  if (PASSWORD_DENYLIST.includes(lower)) {
    return 'That password is too common. Choose a different one.'
  }

  if (context.currentPassword !== undefined && password === context.currentPassword) {
    return 'The new password must be different from the current one.'
  }

  return null
}

/** Usernames are matched case-insensitively and trimmed (VR-AUTH-01). */
export function normalizeUsername(username: string): string {
  return username.trim().toLowerCase()
}
