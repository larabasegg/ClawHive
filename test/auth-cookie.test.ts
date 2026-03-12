import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/router/app.js";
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
  openclawStateDir: "",
  injectionPolicy: "block" as const,
  credentialEncryptionKey: "",
};

const openclawStub = {
  ensurePeerBinding: async () => ({ newBinding: false }),
  forwardMessage: async () => ({ ok: true }),
  forwardSlackWebhookEvent: async () => ({ ok: true, status: 200, body: "" }),
  forwardTelegramWebhookUpdate: async () => ({ ok: true, status: 200, attempts: 1 }),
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

  it("sets a Secure admin session cookie behind a tls proxy", async () => {
    const app = createApp(config, openclawStub as never);

    const response = await app.request("http://test/_admin/session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-Proto": "https",
      },
      body: JSON.stringify({ apiKey: config.adminApiKey }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Secure");
  });

  it("does not set a Secure admin session cookie on plain http without proxy headers", async () => {
    const app = createApp(config, openclawStub as never);

    const response = await app.request("http://test/_admin/session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ apiKey: config.adminApiKey }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).not.toContain("Secure");
  });
});
