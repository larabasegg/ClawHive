/**
 * Structured audit logger.
 *
 * Dual-output: PostgreSQL audit_events table + structured pino logs.
 */

import { getPool } from "../db.js";
import { getLogger } from "../observability/logger.js";

export interface AuditEvent {
  tenant_id: string | null;
  action: string;
  resource: string;
  outcome: "allow" | "deny" | "error";
  detail?: string;
  correlation_id?: string;
  ip?: string;
}

/**
 * Log an audit event to both the database and structured logs.
 */
export async function logAuditEvent(event: AuditEvent): Promise<void> {
  const log = getLogger();
  const now = Date.now();

  // Structured log
  log.info(
    {
      audit: true,
      tenant_id: event.tenant_id,
      action: event.action,
      resource: event.resource,
      outcome: event.outcome,
      detail: event.detail,
      correlation_id: event.correlation_id,
    },
    `audit: ${event.action} ${event.resource} → ${event.outcome}`,
  );

  // DB persistence (best-effort)
  try {
    const pool = getPool();
    await pool.query(
      `INSERT INTO audit_events (tenant_id, action, resource, outcome, detail, correlation_id, ip, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        event.tenant_id,
        event.action,
        event.resource,
        event.outcome,
        event.detail ?? null,
        event.correlation_id ?? null,
        event.ip ?? null,
        now,
      ],
    );
  } catch (err) {
    log.error({ err, event }, "Failed to persist audit event");
  }
}
