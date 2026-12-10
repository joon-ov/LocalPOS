import { describe, expect, it } from 'vitest'
import { normalizeUsername, validateNewPassword } from '../../src/shared/password-policy'

const base = { minLength: 8 }

describe('normalizeUsername', () => {
  it('trims and lowercases for lookup while display keeps casing elsewhere', () => {
    expect(normalizeUsername('  Admin  ')).toBe('admin')
    expect(normalizeUsername('Cashier.One')).toBe('cashier.one')
    expect(normalizeUsername('')).toBe('')
  })
})

describe('validateNewPassword', () => {
  it('enforces the minimum length first', () => {
    expect(validateNewPassword('short', base)).toBe('Use at least 8 characters.')
  })

  it('accepts a long password with no symbol or case requirements', () => {
    expect(validateNewPassword('plain lowercase passphrase', base)).toBeNull()
  })

  it('rejects the username, case-insensitively', () => {
    expect(validateNewPassword('AdminUser', { ...base, username: 'adminuser' })).toBe(
      'The password cannot be the username.',
    )
  })

  it('rejects the store name when it is long enough', () => {
    expect(
      validateNewPassword('MyStoreName', { ...base, storeName: 'mystorename' }),
    ).toBe('The password cannot be the store name.')
  })

  it('rejects common passwords from the denylist', () => {
    expect(validateNewPassword('password', base)).toBe(
      'That password is too common. Choose a different one.',
    )
    expect(validateNewPassword('qwerty123', base)).toBe(
      'That password is too common. Choose a different one.',
    )
  })

  it('rejects reuse of the current password', () => {
    expect(
      validateNewPassword('same-password', { ...base, currentPassword: 'same-password' }),
    ).toBe('The new password must be different from the current one.')
  })

  it('rejects values beyond the maximum length', () => {
    expect(validateNewPassword('a'.repeat(129), base)).toBe('Use at most 128 characters.')
  })
})
