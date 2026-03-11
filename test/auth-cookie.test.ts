import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { issueToken, requireAuth } from "../src/router/middleware/auth.js";

const config = {
  port: 3000,
  logLevel: "info",
  databaseUrl: "postgres://example",
  openclawGatewayUrl: "http://localhost:18789",
  openclawWsUrl: "ws://localhost:18789",
  openclawGatewayToken: "",
  openclawTelegramWebhookInternalUrl: "http://localhost:8788/telegram-webhook",
  openclawSlackWebhookInternalUrl: "http://localhost:18789/slack/events",
  jwtSecret: "test-secret",
  adminApiKey: "test-admin",
  allowPublicRegister: false,
  slackSigningSecret: "",
  twilioAuthToken: "",
  telegramSecretToken: "",
  injectionPolicy: "block" as const,
  credentialEncryptionKey: "",
};

describe("auth middleware cookie support", () => {
  it("authorizes admin session cookie", async () => {
    const token = await issueToken(config.jwtSecret, "admin", "admin", "15m");
    const app = new Hono();
    app.use("*", requireAuth(config));
    app.get("/ok", (c) => c.json({ ok: true }));

    const response = await app.request("http://test/ok", {
      headers: {
        Cookie: `clawhive_admin_session=${encodeURIComponent(token)}`,
      },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});
