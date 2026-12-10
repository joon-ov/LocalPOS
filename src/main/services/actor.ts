import type { Session } from '../../shared/types'

/** The minimum identity needed to attribute an audit row. */
export interface Actor {
  id: string
  username: string
}

export function actorFromSession(session: Session): Actor {
  return { id: session.user.id, username: session.user.username }
}
