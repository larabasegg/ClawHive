/**
 * Admin API routes — tenant listing, metrics, access control, invite codes.
 */

import { Hono } from "hono";
import { listUsers, countUsers, getUserById, setUserStatus } from "../../identity/store.js";
import { createInviteCode, listInviteCodes, revokeInviteCode } from "../../identity/invite.js";
import { logAuditEvent } from "../../security/audit.js";
import { getPool } from "../../db.js";
import { getAllCounters } from "../../observability/metrics.js";
import { bulkUpsertMonthlyCostQuota, upsertMonthlyCostQuota } from "../../quota/governor.js";

export const adminRoutes = new Hono();
const DEFAULT_MONTHLY_COST_CENTS = 2_000;

function dollarsToCents(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  const cents = Math.round(value * 100);
  if (cents <= 0 || cents > 10_000_000_00) return null;
  return cents;
}

// List all tenants (paginated)
adminRoutes.get("/admin/tenants", async (c) => {
  const limit = parseInt(c.req.query("limit") ?? "100", 10);
  const offset = parseInt(c.req.query("offset") ?? "0", 10);

  const [users, total] = await Promise.all([listUsers(limit, offset), countUsers()]);

  return c.json({ users, total, limit, offset });
});

// Approve a tenant
adminRoutes.post("/admin/tenants/:id/approve", async (c) => {
  const userId = c.req.param("id");
  const user = await getUserById(userId);
  if (!user) return c.json({ error: "User not found" }, 404);

  await setUserStatus(userId, "approved");
  await logAuditEvent({
    tenant_id: userId,
    action: "tenant_approved",
    resource: "admin",
    outcome: "allow",
  });
  return c.json({ ok: true, userId, status: "approved" });
});

// Suspend a tenant
adminRoutes.post("/admin/tenants/:id/suspend", async (c) => {
  const userId = c.req.param("id");
  const user = await getUserById(userId);
  if (!user) return c.json({ error: "User not found" }, 404);

  await setUserStatus(userId, "suspended");
  await logAuditEvent({
    tenant_id: userId,
    action: "tenant_suspended",
    resource: "admin",
    outcome: "allow",
  });
  return c.json({ ok: true, userId, status: "suspended" });
});

// Create invite code
adminRoutes.post("/admin/invite-codes", async (c) => {
  const body = await c.req
    .json<{ max_uses?: number; expires_at?: number }>()
    .catch(() => ({}) as { max_uses?: number; expires_at?: number });
  const code = await createInviteCode({
    maxUses: body.max_uses,
    expiresAt: body.expires_at,
    createdBy: "admin",
  });
  return c.json(code, 201);
});

// List invite codes
adminRoutes.get("/admin/invite-codes", async (c) => {
  const codes = await listInviteCodes();
  return c.json({ codes });
});

// Revoke invite code
adminRoutes.delete("/admin/invite-codes/:code", async (c) => {
  const code = c.req.param("code");
  const deleted = await revokeInviteCode(code);
  if (!deleted) return c.json({ error: "Code not found" }, 404);
  return c.json({ ok: true, code });
});

// Quota overview (all users)
adminRoutes.get("/admin/quotas", async (c) => {
  const pool = getPool();
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const result = await pool.query(
    `SELECT
      u.id as user_id,
      u.status,
      u.display_name,
      COALESCE(array_agg(DISTINCT cl.channel) FILTER (WHERE cl.channel IS NOT NULL), '{}') as channels,
      COALESCE(tq.max_cost_per_month_cents, $1) as max_cost_per_month_cents,
      COALESCE(SUM(ul.cost_cents) FILTER (WHERE ul.created_at >= $2), 0) as cost_this_month_cents
    FROM users u
    LEFT JOIN tenant_quotas tq ON tq.user_id = u.id
    LEFT JOIN usage_log ul ON ul.user_id = u.id
    LEFT JOIN channel_links cl ON cl.user_id = u.id
    GROUP BY u.id, u.status, u.display_name, tq.max_cost_per_month_cents
    ORDER BY cost_this_month_cents DESC`,
    [DEFAULT_MONTHLY_COST_CENTS, startOfMonth.getTime()],
  );

  const users = result.rows.map((row) => {
    const maxCost = parseFloat(row.max_cost_per_month_cents as string) || 0;
    const monthCost = parseFloat(row.cost_this_month_cents as string) || 0;
    return {
      user_id: row.user_id as string,
      status: row.status as string,
      display_name: (row.display_name as string) || null,
      channels: (row.channels as string[] | null) || [],
      max_cost_per_month_cents: maxCost,
      cost_this_month_cents: monthCost,
      over_quota: monthCost >= maxCost,
    };
  });

  return c.json({ users });
});

// Bulk update quota for many users.
adminRoutes.put("/admin/quotas/bulk", async (c) => {
  const body = await c.req
    .json<{ user_ids?: string[]; max_cost_per_month_dollars?: number }>()
    .catch(() => ({}) as { user_ids?: string[]; max_cost_per_month_dollars?: number });

  const userIds = Array.isArray(body.user_ids)
    ? body.user_ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];
  const maxCostCents = dollarsToCents(body.max_cost_per_month_dollars);

  if (userIds.length === 0) {
    return c.json({ error: "user_ids must contain at least one user id" }, 400);
  }
  if (maxCostCents == null) {
    return c.json({ error: "max_cost_per_month_dollars must be a positive number" }, 400);
  }

  const updated = await bulkUpsertMonthlyCostQuota(userIds, maxCostCents);
  await logAuditEvent({
    tenant_id: null,
    action: "tenant_quota_bulk_updated",
    resource: "admin",
    outcome: "allow",
    detail: `users=${updated}; max_cost_per_month_cents=${maxCostCents}`,
  });

  return c.json({ ok: true, updated, max_cost_per_month_cents: maxCostCents });
});

// Update quota for one user.
adminRoutes.put("/admin/quotas/:userId", async (c) => {
  const userId = c.req.param("userId");
  const user = await getUserById(userId);
  if (!user) return c.json({ error: "User not found" }, 404);

  const body = await c.req
    .json<{ max_cost_per_month_dollars?: number }>()
    .catch(() => ({}) as { max_cost_per_month_dollars?: number });
  const maxCostCents = dollarsToCents(body.max_cost_per_month_dollars);
  if (maxCostCents == null) {
    return c.json({ error: "max_cost_per_month_dollars must be a positive number" }, 400);
  }

  await upsertMonthlyCostQuota(userId, maxCostCents);
  await logAuditEvent({
    tenant_id: userId,
    action: "tenant_quota_updated",
    resource: "admin",
    outcome: "allow",
    detail: `max_cost_per_month_cents=${maxCostCents}`,
  });

  return c.json({ ok: true, user_id: userId, max_cost_per_month_cents: maxCostCents });
});

// Audit log (paginated, filterable)
adminRoutes.get("/admin/audit", async (c) => {
  const pool = getPool();
  const limit = Math.min(parseInt(c.req.query("limit") ?? "50", 10), 200);
  const offset = parseInt(c.req.query("offset") ?? "0", 10);
  const tenantId = c.req.query("tenant_id") ?? null;
  const action = c.req.query("action") ?? null;
  const outcome = c.req.query("outcome") ?? null;

  const conditions: string[] = [];
  const params: unknown[] = [];
  let paramIdx = 1;

  if (tenantId) {
    conditions.push(`tenant_id = $${paramIdx++}`);
    params.push(tenantId);
  }
  if (action) {
    conditions.push(`action = $${paramIdx++}`);
    params.push(action);
  }
  if (outcome) {
    conditions.push(`outcome = $${paramIdx++}`);
    params.push(outcome);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const [eventsResult, countResult] = await Promise.all([
    pool.query(
      `SELECT id, tenant_id, action, resource, outcome, detail, correlation_id, ip, created_at FROM audit_events ${where} ORDER BY created_at DESC LIMIT $${paramIdx++} OFFSET $${paramIdx++}`,
      [...params, limit, offset],
    ),
    pool.query(`SELECT COUNT(*) as count FROM audit_events ${where}`, params),
  ]);

  return c.json({
    events: eventsResult.rows,
    total: parseInt(countResult.rows[0].count as string, 10),
    limit,
    offset,
  });
});

// Per-user usage breakdown (sorted by cost descending)
adminRoutes.get("/admin/usage/by-user", async (c) => {
  const pool = getPool();
  const result = await pool.query(`
    SELECT
      u.id,
      u.status,
      u.display_name,
      u.created_at,
      u.last_active_at,
      COALESCE(SUM(ul.tokens_used), 0) as total_tokens,
      COALESCE(SUM(ul.cost_cents), 0) as total_cost_cents,
      COUNT(ul.id) as message_count,
      array_agg(DISTINCT cl.channel) FILTER (WHERE cl.channel IS NOT NULL) as channels
    FROM users u
    LEFT JOIN usage_log ul ON ul.user_id = u.id
    LEFT JOIN channel_links cl ON cl.user_id = u.id
    GROUP BY u.id, u.status, u.display_name, u.created_at, u.last_active_at
    ORDER BY total_cost_cents DESC
  `);

  const users = result.rows.map((row) => ({
    id: row.id as string,
    status: row.status as string,
    display_name: (row.display_name as string) || null,
    created_at: row.created_at as string,
    last_active_at: (row.last_active_at as string) || null,
    total_tokens: parseInt(row.total_tokens as string, 10),
    total_cost_cents: parseFloat(row.total_cost_cents as string) || 0,
    message_count: parseInt(row.message_count as string, 10),
    channels: (row.channels as string[] | null) || [],
  }));

  return c.json({ users });
});

// Platform metrics
adminRoutes.get("/admin/metrics", async (c) => {
  const pool = getPool();

  const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

  const [userCount, auditCount, usageResult, statusBreakdown, dailyUsage, dailyCost] =
    await Promise.all([
      pool.query("SELECT COUNT(*) as count FROM users"),
      pool.query("SELECT COUNT(*) as count FROM audit_events"),
      pool.query(
        "SELECT COALESCE(SUM(tokens_used), 0) as total_tokens, COALESCE(SUM(cost_cents), 0) as total_cost_cents FROM usage_log",
      ),
      pool.query("SELECT status, COUNT(*) as count FROM users GROUP BY status"),
      pool.query(
        `SELECT
        TO_CHAR(TO_TIMESTAMP(created_at / 1000.0), 'Dy') as day_label,
        DATE_TRUNC('day', TO_TIMESTAMP(created_at / 1000.0)) as day,
        COALESCE(SUM(tokens_used), 0) as tokens
       FROM usage_log
       WHERE created_at >= $1
       GROUP BY day, day_label
       ORDER BY day`,
        [sevenDaysAgoMs],
      ),
      pool.query(
        `SELECT
        TO_CHAR(TO_TIMESTAMP(created_at / 1000.0), 'Dy') as day_label,
        DATE_TRUNC('day', TO_TIMESTAMP(created_at / 1000.0)) as day,
        COALESCE(SUM(cost_cents), 0) as cost_cents
       FROM usage_log
       WHERE created_at >= $1
       GROUP BY day, day_label
       ORDER BY day`,
        [sevenDaysAgoMs],
      ),
    ]);

  const statusCounts: Record<string, number> = {};
  for (const row of statusBreakdown.rows) {
    statusCounts[row.status as string] = parseInt(row.count as string, 10);
  }

  const dailyTokens: Array<{ label: string; tokens: number }> = dailyUsage.rows.map((row) => ({
    label: row.day_label as string,
    tokens: parseInt(row.tokens as string, 10),
  }));

  const dailyCosts: Array<{ label: string; cost_cents: number }> = dailyCost.rows.map((row) => ({
    label: row.day_label as string,
    cost_cents: parseFloat(row.cost_cents as string) || 0,
  }));

  return c.json({
    tenants: parseInt(userCount.rows[0].count as string, 10),
    audit_events: parseInt(auditCount.rows[0].count as string, 10),
    total_tokens_used: parseInt(usageResult.rows[0].total_tokens as string, 10),
    total_cost_cents: parseFloat(usageResult.rows[0].total_cost_cents as string) || 0,
    status_breakdown: statusCounts,
    daily_usage: dailyTokens,
    daily_cost: dailyCosts,
    counters: getAllCounters(),
  });
});
