/**
 * Main Hono application — composes all route groups and middleware.
 */

import { Hono } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import type { Config } from "../config.js";
import type { OpenClawClient } from "../openclaw/client.js";
import { healthRoutes } from "./routes/health.js";
import { createWebhookRoutes } from "./routes/webhooks.js";
import { adminRoutes } from "./routes/admin.js";
import { tenantRoutes } from "./routes/tenant.js";
import { dashboardRoutes } from "./routes/dashboard.js";
import { ADMIN_SESSION_COOKIE, requireAuth, requireAdmin, issueToken } from "./middleware/auth.js";
import { rateLimit } from "./middleware/rate-limit.js";
import { getLogger } from "../observability/logger.js";

export function createApp(config: Config, openclaw: OpenClawClient): Hono {
  const app = new Hono();
  const log = getLogger();

  // Request logging
  app.use("*", async (c, next) => {
    const start = Date.now();
    await next();
    const ms = Date.now() - start;
    log.info(
      { method: c.req.method, path: c.req.path, status: c.res.status, ms },
      `${c.req.method} ${c.req.path} ${c.res.status} ${ms}ms`,
    );
  });

  // ── Public routes (no auth) ──
  app.route("/", healthRoutes);

  // ── Admin dashboard (HTML UI, auth handled client-side via API key) ──
  app.route("/", dashboardRoutes);

  // ── Webhook routes (signature-verified, no JWT) ──
  const webhooks = createWebhookRoutes(config, openclaw);
  app.route("/", webhooks);

  // ── Auth token issuance ──
  app.post("/api/v1/auth/token", async (c) => {
    const authHeader = c.req.header("Authorization");
    if (authHeader !== `Bearer ${config.adminApiKey}`) {
      return c.json({ error: "Invalid admin API key" }, 401);
    }
    const body = await c.req.json<{ sub: string; role?: "admin" | "tenant" }>();
    if (!body.sub) {
      return c.json({ error: "sub is required" }, 400);
    }
    const token = await issueToken(config.jwtSecret, body.sub, body.role ?? "tenant");
    return c.json({ token });
  });

  // ── Dashboard session (short-lived cookie) ──
  app.post("/_admin/session", async (c) => {
    const body = await c.req.json<{ apiKey?: unknown }>().catch(() => null);
    const apiKey = typeof body?.apiKey === "string" ? body.apiKey : "";
    if (!apiKey || apiKey !== config.adminApiKey) {
      return c.json({ error: "Invalid admin API key" }, 401);
    }

    const token = await issueToken(config.jwtSecret, "admin", "admin", "15m");
    const forwardedProto = c.req.header("X-Forwarded-Proto")?.split(",")[0]?.trim().toLowerCase();
    const isSecure = forwardedProto ? forwardedProto === "https" : c.req.url.startsWith("https://");

    setCookie(c, ADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: isSecure,
      sameSite: "Strict",
      path: "/",
      maxAge: 15 * 60,
    });

    return c.json({ ok: true });
  });

  app.post("/_admin/logout", (c) => {
    deleteCookie(c, ADMIN_SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  });

  const dashboardSessionRoutes = new Hono();
  dashboardSessionRoutes.use("*", requireAuth(config));
  dashboardSessionRoutes.use("*", requireAdmin());
  dashboardSessionRoutes.get("/_admin/session", (c) => c.json({ ok: true }));
  app.route("/", dashboardSessionRoutes);

  // ── Protected routes (JWT or API key required) ──
  const protectedRoutes = new Hono();
  protectedRoutes.use("*", requireAuth(config));
  protectedRoutes.use("*", rateLimit());

  // Tenant self-service
  protectedRoutes.route("/api/v1", tenantRoutes);

  // Admin routes (require admin role)
  const adminGroup = new Hono();
  adminGroup.use("*", requireAdmin());
  adminGroup.route("/api/v1", adminRoutes);
  protectedRoutes.route("/", adminGroup);

  app.route("/", protectedRoutes);

  // 404 fallback
  app.notFound((c) => c.json({ error: "Not found" }, 404));

  // Error handler
  app.onError((err, c) => {
    log.error({ err }, "Unhandled error");
    return c.json({ error: "Internal server error" }, 500);
  });

  return app;
}
