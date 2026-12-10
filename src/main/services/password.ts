import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

/**
 * Password hashing (architecture §9): scrypt N=16384 r=8 p=1, 16-byte salt,
 * 64-byte key, stored as `scrypt$N$r$p$saltB64$hashB64`.
 * Verification is timing-safe. No plaintext password is ever stored or logged.
 */
const SCRYPT_N = 16_384
const SCRYPT_R = 8
const SCRYPT_P = 1
const SALT_BYTES = 16
const KEY_BYTES = 64
const MAX_MEM = 64 * 1024 * 1024

export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES)
  const key = scryptSync(password, salt, KEY_BYTES, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: MAX_MEM
  })
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${key.toString('base64')}`
}

export function verifyPassword(password: string, stored: string): boolean {
  try {
    const parts = stored.split('$')
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false

    const n = Number(parts[1])
    const r = Number(parts[2])
    const p = Number(parts[3])
    const saltB64 = parts[4]
    const hashB64 = parts[5]
    if (!saltB64 || !hashB64) return false
    if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false

    const salt = Buffer.from(saltB64, 'base64')
    const expected = Buffer.from(hashB64, 'base64')
    if (salt.length === 0 || expected.length === 0) return false

    const actual = scryptSync(password, salt, expected.length, {
      N: n,
      r,
      p,
      maxmem: MAX_MEM
    })
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

let dummyHash: string | null = null

/**
 * Equalise response time for unknown usernames (FR-AUTH-15).
 * The result is intentionally discarded.
 */
export function verifyAgainstDummy(password: string): void {
  dummyHash ??= hashPassword('dummy-password-for-timing-only')
  verifyPassword(password, dummyHash)
}
