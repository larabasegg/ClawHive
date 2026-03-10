import { beforeEach, describe, expect, it, vi } from "vitest";

type UsageRow = {
  user_id: string;
  tokens_used: number;
  cost_cents: number;
  created_at: number;
};

const usageLog: UsageRow[] = [];

const quotaByUser = new Map([
  [
    "usr_quota",
    {
      user_id: "usr_quota",
      max_cost_per_month_cents: 1000,
    },
  ],
]);

const pool = {
  query: vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes("SELECT * FROM tenant_quotas")) {
      const userId = params?.[0] as string;
      const row = quotaByUser.get(userId);
      return { rows: row ? [row] : [] };
    }

    if (sql.includes("INSERT INTO usage_log")) {
      usageLog.push({
        user_id: params?.[0] as string,
        tokens_used: params?.[1] as number,
        cost_cents: params?.[2] as number,
        created_at: params?.[3] as number,
      });
      return { rowCount: 1, rows: [] };
    }

    if (sql.includes("SUM(cost_cents)")) {
      const userId = params?.[0] as string;
      const threshold = params?.[1] as number;
      const total = usageLog
        .filter((row) => row.user_id === userId && row.created_at >= threshold)
        .reduce((sum, row) => sum + row.cost_cents, 0);
      return { rows: [{ total: String(total) }] };
    }

    throw new Error(`Unexpected SQL in test: ${sql}`);
  }),
};

vi.mock("../src/db.js", () => ({
  getPool: () => pool,
}));

import {
  checkBudget,
  claimQuotaExceededNotice,
  getQuota,
  recordUsage,
} from "../src/quota/governor.js";

describe("quota governor accounting", () => {
  beforeEach(() => {
    usageLog.length = 0;
    pool.query.mockClear();
  });

  it("records fractional cost_cents values", async () => {
    await recordUsage("usr_quota", 10000, 0.71988);

    expect(usageLog).toHaveLength(1);
    expect(usageLog[0].cost_cents).toBeCloseTo(0.71988, 5);
  });

  it("blocks once monthly cost exceeds quota", async () => {
    await recordUsage("usr_quota", 1, 600);
    await recordUsage("usr_quota", 1, 500);

    const decision = await checkBudget("usr_quota");
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.reason).toContain("Monthly cost");
      expect(decision.action).toBe("block");
    }
  });

  it("defaults monthly quota to $20 for users without explicit quota row", async () => {
    const quota = await getQuota("usr_without_row");

    expect(quota.max_cost_per_month_cents).toBe(2000);
  });

  it("sends quota notice once per user per month", async () => {
    const now = Date.UTC(2026, 2, 3, 12, 0, 0); // 2026-03-03

    const first = await claimQuotaExceededNotice("usr_quota", now);
    const second = await claimQuotaExceededNotice("usr_quota", now + 60_000);
    const nextMonth = await claimQuotaExceededNotice("usr_quota", Date.UTC(2026, 3, 1, 0, 1, 0));

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(nextMonth).toBe(true);
  });
});
