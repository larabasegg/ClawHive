/**
 * Event deduplication middleware.
 *
 * Uses PostgreSQL INSERT ON CONFLICT for atomic claim semantics.
 */

import { getPool } from "../../db.js";
import { getLogger } from "../../observability/logger.js";

const DEFAULT_TTL_SECONDS = 300; // 5 minutes

/**
 * Attempt to claim an event dedupe key. Returns true if this is the first
 * claim (event is new), false if already seen.
 */
export async function claimEventDedupe(
  key: string,
  ttlSeconds = DEFAULT_TTL_SECONDS,
): Promise<boolean> {
  const log = getLogger();
  const pool = getPool();
  const now = Date.now();
  const expiresAt = now + ttlSeconds * 1000;

  try {
    await pool.query("DELETE FROM webhook_dedupe WHERE expires_at <= $1", [now]);

    const result = await pool.query(
      "INSERT INTO webhook_dedupe (dedupe_key, expires_at, created_at) VALUES ($1, $2, $3) ON CONFLICT (dedupe_key) DO NOTHING",
      [key, expiresAt, now],
    );
    return (result.rowCount ?? 0) > 0;
  } catch (err) {
    log.error({ err, key }, "Dedupe DB check failed");
    return true;
  }
}
