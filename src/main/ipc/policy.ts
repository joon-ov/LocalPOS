import type { Role } from '../../shared/constants'
import { AppError } from '../../shared/errors'
import type { Session } from '../../shared/types'

/**
 * Declarative access rules per channel (architecture §4.3).
 * Kept pure so the matrix can be tested without Electron.
 */
export interface ChannelPolicy {
  public?: boolean
  /** Password change, logout and lock must stay reachable while forced. */
  allowDuringPasswordChange?: boolean
  roles?: readonly Role[]
}

export function checkAccess(policy: ChannelPolicy, session: Session | null): AppError | null {
  if (policy.public) return null

  if (!session) {
    return new AppError('AUTH_REQUIRED', 'Please sign in again.')
  }

  if (session.mustChangePassword && !policy.allowDuringPasswordChange) {
    return new AppError('FORBIDDEN', 'Change your password to continue.')
  }

  if (policy.roles && !policy.roles.includes(session.user.role)) {
    return new AppError('FORBIDDEN', 'You do not have permission to do that.')
  }

  return null
}
