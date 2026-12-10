import { randomUUID } from 'node:crypto'
import type { DatabasePort } from '../db/port'

/**
 * Append-only audit trail (constitution 5.5, architecture §5).
 * Call within the same transaction as the action it describes where atomicity
 * matters. Never pass passwords, hashes or session tokens in `details`.
 */
export interface AuditEntry {
  userId?: string | null
  username?: string | null
  action: string
  entity?: string | null
  entityId?: string | null
  details?: Record<string, unknown> | null
  createdAt?: string
}

export class AuditService {
  constructor(private readonly db: DatabasePort) {}

  record(entry: AuditEntry): void {
    this.db
      .prepare(
        `INSERT INTO audit_log (id, user_id, username, action, entity, entity_id, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        randomUUID(),
        entry.userId ?? null,
        entry.username ?? null,
        entry.action,
        entry.entity ?? null,
        entry.entityId ?? null,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.createdAt ?? new Date().toISOString()
      )
  }
}
