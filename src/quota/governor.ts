/**
 * Per-tenant token/cost quota governor.
 *
 * Enforces budget limits before and after LLM calls.
 */

import { getPool } from "../db.js";
import { getLogger } from "../observability/logger.js";

export interface TenantQuota {
  user_id: string;
  max_cost_per_month_cents: number;
}

export interface UsageSnapshot {
  cost_this_month_cents: number;
}

export type QuotaDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: string;
      action: "block" | "degrade";
      usageCostCents?: number;
      quotaCostCents?: number;
      resetAtMs?: number;
    };

const DEFAULT_QUOTA: Omit<TenantQuota, "user_id"> = {
  max_cost_per_month_cents: 2_000, // $20
};

/**
 * Get or create quota for a tenant.
 */
export async function getQuota(userId: string): Promise<TenantQuota> {
  const pool = getPool();
  const result = await pool.query("SELECT * FROM tenant_quotas WHERE user_id = $1", [userId]);
  if (result.rows[0]) {
    return result.rows[0] as TenantQuota;
  }
  return { user_id: userId, ...DEFAULT_QUOTA };
}

/**
 * Pre-call budget check. Returns whether the call should proceed.
 */
export async function checkBudget(userId: string): Promise<QuotaDecision> {
  const log = getLogger();
  const quota = await getQuota(userId);
  const usage = await getUsageSnapshot(userId);

  if (usage.cost_this_month_cents >= quota.max_cost_per_month_cents) {
    const resetAtMs = getStartOfNextMonthMs();
    log.warn({ userId, usage }, "Monthly cost limit exceeded");
    return {
      allowed: false,
      reason: "Monthly cost limit exceeded",
      action: "block",
      usageCostCents: usage.cost_this_month_cents,
      quotaCostCents: quota.max_cost_per_month_cents,
      resetAtMs,
    };
  }

  return { allowed: true };
}

/**
 * Post-call usage recording.
 */
export async function recordUsage(
  userId: string,
  tokensUsed: number,
  costCents: number,
): Promise<void> {
  const pool = getPool();
  const now = Date.now();
  await pool.query(
    `INSERT INTO usage_log (user_id, tokens_used, cost_cents, created_at)
     VALUES ($1, $2, $3, $4)`,
    [userId, tokensUsed, costCents, now],
  );
}

export async function upsertMonthlyCostQuota(
  userId: string,
  maxCostPerMonthCents: number,
): Promise<void> {
  const pool = getPool();
  const now = Date.now();
  await pool.query(
    `INSERT INTO tenant_quotas (
      user_id,
      max_cost_per_month_cents,
      updated_at
    )
    VALUES ($1, $2, $3)
    ON CONFLICT (user_id)
    DO UPDATE SET
      max_cost_per_month_cents = EXCLUDED.max_cost_per_month_cents,
      updated_at = EXCLUDED.updated_at`,
    [userId, maxCostPerMonthCents, now],
  );
}

export async function bulkUpsertMonthlyCostQuota(
  userIds: string[],
  maxCostPerMonthCents: number,
): Promise<number> {
  if (userIds.length === 0) return 0;
  const pool = getPool();
  const now = Date.now();
  await Promise.all(
    userIds.map((userId) =>
      pool.query(
        `INSERT INTO tenant_quotas (
          user_id,
          max_cost_per_month_cents,
          updated_at
        )
        VALUES ($1, $2, $3)
        ON CONFLICT (user_id)
        DO UPDATE SET
          max_cost_per_month_cents = EXCLUDED.max_cost_per_month_cents,
          updated_at = EXCLUDED.updated_at`,
        [userId, maxCostPerMonthCents, now],
      ),
    ),
  );
  return userIds.length;
}

const notifiedCache = new Map<string, number>();

export async function claimQuotaExceededNotice(
  userId: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const monthKey = getYearMonthKey(nowMs);
  const cacheKey = `${userId}:${monthKey}`;
  const nextMonth = getStartOfNextMonthMs(nowMs);

  const expiresAt = notifiedCache.get(cacheKey);
  if (expiresAt && nowMs < expiresAt) {
    return false;
  }

  notifiedCache.set(cacheKey, nextMonth);

  for (const [k, exp] of notifiedCache) {
    if (nowMs >= exp) notifiedCache.delete(k);
  }

  return true;
}

/**
 * Get current usage snapshot for a tenant.
 */
async function getUsageSnapshot(userId: string): Promise<UsageSnapshot> {
  const pool = getPool();
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const result = await pool.query(
    "SELECT COALESCE(SUM(cost_cents), 0) as total FROM usage_log WHERE user_id = $1 AND created_at >= $2",
    [userId, startOfMonth.getTime()],
  );

  return {
    cost_this_month_cents: parseFloat(result.rows[0].total as string) || 0,
  };
}

function getYearMonthKey(nowMs: number): string {
  const d = new Date(nowMs);
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${d.getUTCFullYear()}-${month}`;
}

function getStartOfNextMonthMs(nowMs = Date.now()): number {
  const now = new Date(nowMs);
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0);
}
