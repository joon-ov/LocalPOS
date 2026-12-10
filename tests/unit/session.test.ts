import { describe, expect, it } from 'vitest'
import { idleLockMs, isIdleExpired, IDLE_CHECK_INTERVAL_MS } from '../../src/shared/session'

describe('session timing helpers', () => {
  it('converts minutes to milliseconds', () => {
    expect(idleLockMs(15)).toBe(900_000)
    expect(idleLockMs(0.05)).toBe(3_000)
  })

  it('treats non-positive or invalid values as disabled', () => {
    expect(idleLockMs(0)).toBe(0)
    expect(idleLockMs(-5)).toBe(0)
    expect(idleLockMs(Number.NaN)).toBe(0)
  })

  it('detects idle expiry only after the timeout', () => {
    const start = 1_000_000
    expect(isIdleExpired(start, start + 2_999, 3_000)).toBe(false)
    expect(isIdleExpired(start, start + 3_000, 3_000)).toBe(true)
    expect(isIdleExpired(start, start + 10_000, 3_000)).toBe(true)
  })

  it('never expires when the timeout is disabled', () => {
    expect(isIdleExpired(0, Number.MAX_SAFE_INTEGER, 0)).toBe(false)
  })

  it('keeps the idle check interval short enough to be responsive', () => {
    expect(IDLE_CHECK_INTERVAL_MS).toBe(5_000)
  })
})
