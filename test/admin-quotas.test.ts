import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

type QuotaRow = {
  user_id: string;
  max_cost_per_month_cents: number;
};

const quotaByUser = new Map<string, QuotaRow>([
  ["usr_1", { user_id: "usr_1", max_cost_per_month_cents: 2000 }],
  ["usr_2", { user_id: "usr_2", max_cost_per_month_cents: 3500 }],
]);

const usageByUser = new Map<string, number>([
  ["usr_1", 1250],
  ["usr_2", 4100],
]);

const pool = {
  query: vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes("INSERT INTO tenant_quotas")) {
      const userId = params?.[0] as string;
      const maxCost = params?.[1] as number;
      quotaByUser.set(userId, { user_id: userId, max_cost_per_month_cents: maxCost });
      return { rowCount: 1, rows: [] };
    }

    if (sql.includes("SELECT") && sql.includes("FROM users u") && sql.includes("tenant_quotas")) {
      return {
        rows: Array.from(quotaByUser.values()).map((row) => ({
          user_id: row.user_id,
          display_name: row.user_id,
          status: "approved",
          max_cost_per_month_cents: row.max_cost_per_month_cents,
          cost_this_month_cents: usageByUser.get(row.user_id) ?? 0,
        })),
      };
    }

    throw new Error(`Unexpected SQL in admin-quotas test: ${sql}`);
  }),
};

vi.mock("../src/db.js", () => ({
  getPool: () => pool,
}));

vi.mock("../src/identity/store.js", () => ({
  listUsers: vi.fn(async () => []),
  countUsers: vi.fn(async () => 0),
  getUserById: vi.fn(async () => ({ id: "usr_1", status: "approved", created_at: Date.now() })),
  setUserStatus: vi.fn(async () => {}),
}));

vi.mock("../src/identity/invite.js", () => ({
  createInviteCode: vi.fn(async () => ({ code: "TEST", uses: 0, max_uses: 1 })),
  listInviteCodes: vi.fn(async () => []),
  revokeInviteCode: vi.fn(async () => true),
}));

vi.mock("../src/security/audit.js", () => ({
  logAuditEvent: vi.fn(async () => {}),
}));

vi.mock("../src/observability/metrics.js", () => ({
  getAllCounters: vi.fn(() => ({})),
}));

import { adminRoutes } from "../src/router/routes/admin.js";

describe("admin quota management routes", () => {
  let app: Hono;

  beforeEach(() => {
    pool.query.mockClear();
    app = new Hono();
    app.route("/api/v1", adminRoutes);
  });

  it("updates one user's monthly quota from dollars", async () => {
    const response = await app.request("http://test/api/v1/admin/quotas/usr_1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ max_cost_per_month_dollars: 55.25 }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        ok: true,
        user_id: "usr_1",
        max_cost_per_month_cents: 5525,
      }),
    );
  });

  it("bulk updates monthly quota for multiple users", async () => {
    const response = await app.request("http://test/api/v1/admin/quotas/bulk", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_ids: ["usr_1", "usr_2"],
        max_cost_per_month_dollars: 30,
      }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      updated: 2,
      max_cost_per_month_cents: 3000,
    });
  });

  it("lists quota limits with this-month usage", async () => {
    const response = await app.request("http://test/api/v1/admin/quotas");

    expect(response.status).toBe(200);
    const payload = (await response.json()) as { users: Array<Record<string, unknown>> };

    expect(payload.users).toHaveLength(2);
    expect(payload.users[0]).toEqual(
      expect.objectContaining({
        user_id: expect.any(String),
        max_cost_per_month_cents: expect.any(Number),
        cost_this_month_cents: expect.any(Number),
      }),
    );
  });
});
