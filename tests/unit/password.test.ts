import { describe, expect, it } from 'vitest'
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../../src/main/services/password'

describe('password hashing', () => {
  it('stores scrypt$N$r$p$salt$hash with the approved parameters', () => {
    const stored = hashPassword('correct horse')
    const parts = stored.split('$')
    expect(parts).toHaveLength(6)
    expect(parts[0]).toBe('scrypt')
    expect(parts[1]).toBe('16384')
    expect(parts[2]).toBe('8')
    expect(parts[3]).toBe('1')
    expect(parts[4]?.length).toBeGreaterThan(0)
    expect(parts[5]?.length).toBeGreaterThan(0)
  })

  it('verifies the correct password and rejects a wrong one', () => {
    const stored = hashPassword('correct horse')
    expect(verifyPassword('correct horse', stored)).toBe(true)
    expect(verifyPassword('correct horse ', stored)).toBe(false)
    expect(verifyPassword('Correct horse', stored)).toBe(false)
  })

  it('produces a different hash for the same password (random salt)', () => {
    expect(hashPassword('same-password')).not.toBe(hashPassword('same-password'))
  })

  it('rejects malformed or unsupported stored values without throwing', () => {
    expect(verifyPassword('x', '')).toBe(false)
    expect(verifyPassword('x', 'plaintext')).toBe(false)
    expect(verifyPassword('x', 'bcrypt$16384$8$1$c2FsdA==$aGFzaA==')).toBe(false)
    expect(verifyPassword('x', 'scrypt$notanumber$8$1$c2FsdA==$aGFzaA==')).toBe(false)
    expect(verifyPassword('x', 'scrypt$16384$8$1$$')).toBe(false)
  })

  it('performs a dummy verification for unknown users without exposing a result', () => {
    expect(() => verifyAgainstDummy('anything')).not.toThrow()
    expect(() => verifyAgainstDummy('anything')).not.toThrow()
  })
})
