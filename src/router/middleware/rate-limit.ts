/**
 * Per-tenant rate limiting using an in-process sliding window.
 *
 * Sufficient for single-instance deployments. For multi-instance setups,
 * consider adding a shared store (e.g. PostgreSQL or Redis).
 */

import type { Context, Next } from "hono";
import { getLogger } from "../../observability/logger.js";

interface RateLimitOptions {
  /** Max requests per window */
  maxRequests: number;
  /** Window size in seconds */
  windowSeconds: number;
}

const DEFAULT_OPTIONS: RateLimitOptions = {
  maxRequests: 60,
  windowSeconds: 60,
};

const windows = new Map<string, number[]>();

const CLEANUP_INTERVAL_MS = 60_000;
let lastCleanup = Date.now();

function cleanupStaleEntries(windowMs: number) {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
  lastCleanup = now;
  const cutoff = now - windowMs;
  for (const [key, timestamps] of windows) {
    const filtered = timestamps.filter((t) => t > cutoff);
    if (filtered.length === 0) {
      windows.delete(key);
    } else {
      windows.set(key, filtered);
    }
  }
}

/**
 * Rate limit middleware. Extracts tenant from claims or IP.
 */
export function rateLimit(opts: Partial<RateLimitOptions> = {}) {
  const { maxRequests, windowSeconds } = { ...DEFAULT_OPTIONS, ...opts };
  const windowMs = windowSeconds * 1000;

  return async (c: Context, next: Next) => {
    const log = getLogger();
    const claims = c.get("claims") as { sub?: string } | undefined;
    const identifier = claims?.sub ?? c.req.header("x-forwarded-for") ?? "anonymous";

    try {
      const now = Date.now();
      const windowStart = now - windowMs;

      let timestamps = windows.get(identifier) ?? [];
      timestamps = timestamps.filter((t) => t > windowStart);
      timestamps.push(now);
      windows.set(identifier, timestamps);

      cleanupStaleEntries(windowMs);

      const count = timestamps.length;

      c.header("X-RateLimit-Limit", String(maxRequests));
      c.header("X-RateLimit-Remaining", String(Math.max(0, maxRequests - count)));
      c.header("X-RateLimit-Reset", String(Math.ceil((now + windowMs) / 1000)));

      if (count > maxRequests) {
        return c.json({ error: "Rate limit exceeded", retryAfter: windowSeconds }, 429);
      }
    } catch (err) {
      log.warn({ err }, "Rate limit check failed, allowing request");
    }

    return next();
  };
}
