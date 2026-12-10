/** Session timing helpers shared by the session service and its tests. */

export const IDLE_CHECK_INTERVAL_MS = 5000

export function idleLockMs(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0
  return Math.round(minutes * 60_000)
}

export function isIdleExpired(lastActivityAt: number, now: number, timeoutMs: number): boolean {
  if (timeoutMs <= 0) return false
  return now - lastActivityAt >= timeoutMs
}
