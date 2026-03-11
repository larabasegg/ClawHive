/**
 * Health and readiness endpoints.
 */

import { Hono } from "hono";
import { getPool } from "../../db.js";

export const healthRoutes = new Hono();

healthRoutes.get("/health", (c) => {
  return c.json({ status: "ok", service: "clawhive-router", version: "0.1.0" });
});

healthRoutes.get("/ready", async (c) => {
  const checks: Record<string, string> = {};

  try {
    const pool = getPool();
    await pool.query("SELECT 1");
    checks.database = "ok";
  } catch {
    checks.database = "error";
  }

  const allOk = Object.values(checks).every((v) => v === "ok");
  return c.json({ status: allOk ? "ready" : "degraded", checks }, allOk ? 200 : 503);
});
