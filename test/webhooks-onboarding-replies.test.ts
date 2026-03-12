import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/security/verify.js", () => ({
  verifySlackSignature: vi.fn(() => true),
  verifyTwilioSignature: vi.fn(() => true),
  verifyTelegramSecret: vi.fn(() => true),
}));

vi.mock("../src/router/middleware/dedupe.js", () => ({
  claimEventDedupe: vi.fn(async () => true),
}));

vi.mock("../src/identity/resolve.js", () => ({
  resolveTenant: vi.fn(async () => ({
    userId: "usr_test",
    agentId: "user-usr-test",
    status: "pending",
    isNew: true,
  })),
}));

vi.mock("../src/security/injection.js", () => ({
  detectInjection: vi.fn(() => false),
}));

vi.mock("../src/security/audit.js", () => ({
  logAuditEvent: vi.fn(async () => {}),
}));

vi.mock("../src/quota/governor.js", () => ({
  checkBudget: vi.fn(async () => ({ allowed: true })),
  recordUsage: vi.fn(async () => {}),
  claimQuotaExceededNotice: vi.fn(async () => true),
}));

vi.mock("../src/identity/access.js", () => ({
  checkAccess: vi.fn(async () => ({
    allowed: false,
    reason: "Approval pending. Please wait for admin review.",
    isPending: true,
  })),
}));

vi.mock("../src/identity/store.js", () => ({
  touchUser: vi.fn(async () => {}),
}));

vi.mock("../src/identity/link-code.js", () => ({
  createLinkCode: vi.fn(async () => ({
    code: "LINK-ABC123",
    user_id: "usr_test",
    expires_at: Date.now() + 10 * 60 * 1000,
    used_at: null,
    created_at: Date.now(),
  })),
  extractLinkCode: vi.fn(() => null),
  redeemLinkCode: vi.fn(async () => ({ redeemed: false, reason: "invalid" as const })),
}));

vi.mock("../src/openclaw/session-usage.js", () => ({
  prepareUsageCapture: vi.fn(async () => null),
}));

vi.mock("../src/observability/metrics.js", () => ({
  countRequest: vi.fn(),
  countTenantRequest: vi.fn(),
  countForward: vi.fn(),
  countDedupe: vi.fn(),
  countQuotaBlock: vi.fn(),
  countInjectionDetected: vi.fn(),
}));

vi.mock("../src/security/policy.js", () => ({
  validateCommand: vi.fn(() => ({ allowed: true })),
  validateNetworkAccess: vi.fn(() => ({ allowed: true })),
}));

vi.mock("../src/security/credentials.js", () => ({
  detectKeyPattern: vi.fn(() => false),
}));

import type { Config } from "../src/config.js";
import { checkAccess } from "../src/identity/access.js";
import { createLinkCode, extractLinkCode, redeemLinkCode } from "../src/identity/link-code.js";
import { resolveTenant } from "../src/identity/resolve.js";
import { checkBudget, claimQuotaExceededNotice } from "../src/quota/governor.js";
import { createWebhookRoutes } from "../src/router/routes/webhooks.js";
import { logAuditEvent } from "../src/security/audit.js";
import { verifyTelegramSecret } from "../src/security/verify.js";

function getFirstPostedSlackText(fetchMock: ReturnType<typeof vi.fn>): string {
  const firstCall = fetchMock.mock.calls[0] as unknown[] | undefined;
  const init = firstCall?.[1];
  if (!init || typeof init !== "object") return "";
  const body = (init as { body?: unknown }).body;
  if (typeof body !== "string") return "";
  const parsed = JSON.parse(body) as { text?: string };
  return parsed.text ?? "";
}

const baseConfig: Config = {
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
  slackSigningSecret: "slack-secret",
  twilioAuthToken: "twilio-secret",
  telegramSecretToken: "tg-secret",
  openclawStateDir: "",
  injectionPolicy: "block",
  credentialEncryptionKey: "",
};

const openclawStub = {
  ensurePeerBinding: vi.fn(async () => ({ newBinding: false })),
  forwardMessage: vi.fn(async () => ({ ok: true })),
  forwardSlackWebhookEvent: vi.fn(async () => ({ ok: true, status: 200, body: "" })),
  forwardTelegramWebhookUpdate: vi.fn(async () => ({ ok: true, status: 200, attempts: 1 })),
};

describe("webhooks onboarding replies", () => {
  const originalSlackToken = process.env.SLACK_BOT_TOKEN;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SLACK_BOT_TOKEN = "xoxb-test-token";
    vi.mocked(verifyTelegramSecret).mockReturnValue(true);
    vi.mocked(resolveTenant).mockResolvedValue({
      userId: "usr_test",
      agentId: "user-usr-test",
      status: "pending",
      isNew: true,
    });
    vi.mocked(checkAccess).mockResolvedValue({
      allowed: false,
      reason: "Approval pending. Please wait for admin review.",
      isPending: true,
    });
    vi.mocked(createLinkCode).mockResolvedValue({
      code: "LINK-ABC123",
      user_id: "usr_test",
      expires_at: Date.now() + 10 * 60 * 1000,
      used_at: null,
      created_at: Date.now(),
    });
    vi.mocked(extractLinkCode).mockReturnValue(null);
    vi.mocked(redeemLinkCode).mockResolvedValue({ redeemed: false, reason: "invalid" });
  });

  afterEach(() => {
    if (originalSlackToken === undefined) {
      delete process.env.SLACK_BOT_TOKEN;
    } else {
      process.env.SLACK_BOT_TOKEN = originalSlackToken;
    }
    vi.unstubAllGlobals();
  });

  it("posts a Slack onboarding message when access is denied", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const payload = {
      event_id: "Ev01",
      event: {
        user: "U123",
        channel: "D456",
        text: "hello",
      },
    };

    const response = await app.request("http://test/webhooks/slack/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Slack-Request-Timestamp": "12345",
        "X-Slack-Signature": "v0=fake",
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledWith(
      "https://slack.com/api/chat.postMessage",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer xoxb-test-token",
        }),
      }),
    );

    const firstCall = fetchMock.mock.calls[0] as unknown[] | undefined;
    const init = firstCall?.[1] as { body?: string } | undefined;
    const fetchBody = JSON.parse(init?.body ?? "{}") as { channel?: string; text?: string };
    expect(fetchBody.channel).toBe("D456");
    expect(fetchBody.text).toContain("Approval pending");
  });

  it("returns inline Telegram sendMessage payload when access is denied", async () => {
    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const update = {
      update_id: 42,
      message: {
        message_id: 100,
        from: { id: 777, first_name: "New" },
        chat: { id: 777, type: "private" },
        text: "hello",
      },
    };

    const response = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "tg-secret",
      },
      body: JSON.stringify(update),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      method: "sendMessage",
      chat_id: 777,
      text: "Approval pending. Please wait for admin review.",
    });
  });

  it("fails closed when Telegram secret token is not configured", async () => {
    const app = createWebhookRoutes(
      {
        ...baseConfig,
        telegramSecretToken: "",
      },
      openclawStub as never,
    );
    const update = {
      update_id: 420,
      message: {
        message_id: 1000,
        from: { id: 777, first_name: "New" },
        chat: { id: 777, type: "private" },
        text: "hello",
      },
    };

    const response = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(update),
    });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "TELEGRAM_SECRET_TOKEN not configured",
    });
  });

  it("rejects Telegram requests with an invalid configured secret", async () => {
    vi.mocked(verifyTelegramSecret).mockReturnValue(false);
    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const update = {
      update_id: 421,
      message: {
        message_id: 1001,
        from: { id: 777, first_name: "New" },
        chat: { id: 777, type: "private" },
        text: "hello",
      },
    };

    const response = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "wrong-secret",
      },
      body: JSON.stringify(update),
    });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid Telegram secret",
    });
  });

  it("sends Slack welcome when invite code is redeemed", async () => {
    vi.mocked(checkAccess).mockResolvedValue({
      allowed: true,
      inviteRedeemed: true,
    });

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const payload = {
      event_id: "Ev02",
      event: {
        user: "U123",
        channel: "D456",
        text: "invite: ABCD1234",
      },
    };

    const response = await app.request("http://test/webhooks/slack/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Slack-Request-Timestamp": "12345",
        "X-Slack-Signature": "v0=fake",
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledWith(
      "https://slack.com/api/chat.postMessage",
      expect.objectContaining({ method: "POST" }),
    );

    const firstCall = fetchMock.mock.calls[0] as unknown[] | undefined;
    const init = firstCall?.[1] as { body?: string } | undefined;
    const fetchBody = JSON.parse(init?.body ?? "{}") as { channel?: string; text?: string };
    expect(fetchBody.channel).toBe("D456");
    expect(fetchBody.text).toContain("you're all set");
  });

  it("returns Telegram welcome when invite code is redeemed", async () => {
    vi.mocked(checkAccess).mockResolvedValue({
      allowed: true,
      inviteRedeemed: true,
    });

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const update = {
      update_id: 43,
      message: {
        message_id: 101,
        from: { id: 888, first_name: "New" },
        chat: { id: 888, type: "private" },
        text: "invite: ABCD1234",
      },
    };

    const response = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "tg-secret",
      },
      body: JSON.stringify(update),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      method: "sendMessage",
      chat_id: 888,
      text: "Your invite code worked — you're all set! Send me a message to get started.",
    });
  });

  it("posts a Slack link code for approved users and skips forwarding", async () => {
    vi.mocked(resolveTenant).mockResolvedValue({
      userId: "usr_test",
      agentId: "user-usr-test",
      status: "approved",
      isNew: false,
    });
    vi.mocked(checkAccess).mockResolvedValue({ allowed: true });

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const payload = {
      event_id: "EvLink01",
      event: {
        user: "U123",
        channel: "D456",
        channel_type: "im",
        text: "/link",
      },
    };

    const response = await app.request("http://test/webhooks/slack/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Slack-Request-Timestamp": "12345",
        "X-Slack-Signature": "v0=fake",
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(createLinkCode).toHaveBeenCalledWith("usr_test");
    expect(checkBudget).not.toHaveBeenCalled();
    expect(openclawStub.forwardSlackWebhookEvent).not.toHaveBeenCalled();
    expect(getFirstPostedSlackText(fetchMock)).toContain("LINK-ABC123");
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "link_code_created",
        detail: "issued",
      }),
    );
  });

  it("redeems Slack link codes in direct messages before tenant provisioning", async () => {
    vi.mocked(extractLinkCode).mockReturnValue("LINK-ABC123");
    vi.mocked(redeemLinkCode).mockResolvedValue({ redeemed: true, userId: "usr_linked" });

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const payload = {
      event_id: "EvLinkRedeem01",
      event: {
        user: "U123",
        channel: "D456",
        channel_type: "im",
        text: "link: LINK-ABC123",
      },
    };

    const response = await app.request("http://test/webhooks/slack/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Slack-Request-Timestamp": "12345",
        "X-Slack-Signature": "v0=fake",
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(resolveTenant).not.toHaveBeenCalled();
    expect(checkAccess).not.toHaveBeenCalled();
    expect(openclawStub.forwardSlackWebhookEvent).not.toHaveBeenCalled();
    expect(getFirstPostedSlackText(fetchMock)).toContain("now linked");
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "link_code_redeemed",
        detail: "linked",
      }),
    );
  });

  it("refuses to issue Slack link codes outside direct messages", async () => {
    vi.mocked(resolveTenant).mockResolvedValue({
      userId: "usr_test",
      agentId: "user-usr-test",
      status: "approved",
      isNew: false,
    });
    vi.mocked(checkAccess).mockResolvedValue({ allowed: true });

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const payload = {
      event_id: "EvLinkPublic01",
      event: {
        user: "U123",
        channel: "C456",
        channel_type: "channel",
        text: "/link",
      },
    };

    const response = await app.request("http://test/webhooks/slack/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Slack-Request-Timestamp": "12345",
        "X-Slack-Signature": "v0=fake",
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(createLinkCode).not.toHaveBeenCalled();
    expect(openclawStub.forwardSlackWebhookEvent).not.toHaveBeenCalled();
    expect(getFirstPostedSlackText(fetchMock)).toContain("direct message");
  });

  it("returns a Telegram link code for approved users and skips forwarding", async () => {
    vi.mocked(resolveTenant).mockResolvedValue({
      userId: "usr_test",
      agentId: "user-usr-test",
      status: "approved",
      isNew: false,
    });
    vi.mocked(checkAccess).mockResolvedValue({ allowed: true });

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const update = {
      update_id: 50,
      message: {
        message_id: 150,
        from: { id: 777, first_name: "Linked" },
        chat: { id: 777, type: "private" },
        text: "/link",
      },
    };

    const response = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "tg-secret",
      },
      body: JSON.stringify(update),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      method: "sendMessage",
      chat_id: 777,
      text: expect.stringContaining("LINK-ABC123"),
    });
    expect(createLinkCode).toHaveBeenCalledWith("usr_test");
    expect(checkBudget).not.toHaveBeenCalled();
    expect(openclawStub.forwardTelegramWebhookUpdate).not.toHaveBeenCalled();
  });

  it("refuses to issue Telegram link codes outside private chats", async () => {
    vi.mocked(resolveTenant).mockResolvedValue({
      userId: "usr_test",
      agentId: "user-usr-test",
      status: "approved",
      isNew: false,
    });
    vi.mocked(checkAccess).mockResolvedValue({ allowed: true });

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const update = {
      update_id: 500,
      message: {
        message_id: 1500,
        from: { id: 777, first_name: "Linked" },
        chat: { id: -100777, type: "group" },
        text: "/link",
      },
    };

    const response = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "tg-secret",
      },
      body: JSON.stringify(update),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      method: "sendMessage",
      chat_id: -100777,
      text: expect.stringContaining("private chat"),
    });
    expect(createLinkCode).not.toHaveBeenCalled();
    expect(openclawStub.forwardTelegramWebhookUpdate).not.toHaveBeenCalled();
  });

  it("redeems Telegram link codes before tenant provisioning", async () => {
    vi.mocked(extractLinkCode).mockReturnValue("LINK-ABC123");
    vi.mocked(redeemLinkCode).mockResolvedValue({ redeemed: true, userId: "usr_linked" });

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const update = {
      update_id: 51,
      message: {
        message_id: 151,
        from: { id: 999, first_name: "New" },
        chat: { id: 999, type: "private" },
        text: "link: LINK-ABC123",
      },
    };

    const response = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "tg-secret",
      },
      body: JSON.stringify(update),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      method: "sendMessage",
      chat_id: 999,
      text: expect.stringContaining("now linked"),
    });
    expect(resolveTenant).not.toHaveBeenCalled();
    expect(checkAccess).not.toHaveBeenCalled();
    expect(openclawStub.forwardTelegramWebhookUpdate).not.toHaveBeenCalled();
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "link_code_redeemed",
        detail: "linked",
      }),
    );
  });

  it("returns a safe Telegram failure for invalid link codes", async () => {
    vi.mocked(extractLinkCode).mockReturnValue("LINK-ABC123");
    vi.mocked(redeemLinkCode).mockResolvedValue({ redeemed: false, reason: "invalid" });

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const update = {
      update_id: 52,
      message: {
        message_id: 152,
        from: { id: 1000, first_name: "New" },
        chat: { id: 1000, type: "private" },
        text: "LINK-ABC123",
      },
    };

    const response = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "tg-secret",
      },
      body: JSON.stringify(update),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      method: "sendMessage",
      chat_id: 1000,
      text: expect.stringContaining("invalid"),
    });
    expect(resolveTenant).not.toHaveBeenCalled();
    expect(checkAccess).not.toHaveBeenCalled();
    expect(openclawStub.forwardTelegramWebhookUpdate).not.toHaveBeenCalled();
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "link_code_failed",
        detail: "reason=invalid",
      }),
    );
  });

  it("refuses to redeem Telegram link codes outside private chats", async () => {
    vi.mocked(extractLinkCode).mockReturnValue("LINK-ABC123");

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const update = {
      update_id: 520,
      message: {
        message_id: 1520,
        from: { id: 1000, first_name: "New" },
        chat: { id: -1000, type: "group" },
        text: "LINK-ABC123",
      },
    };

    const response = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "tg-secret",
      },
      body: JSON.stringify(update),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      method: "sendMessage",
      chat_id: -1000,
      text: expect.stringContaining("private chat"),
    });
    expect(redeemLinkCode).not.toHaveBeenCalled();
    expect(resolveTenant).not.toHaveBeenCalled();
    expect(openclawStub.forwardTelegramWebhookUpdate).not.toHaveBeenCalled();
  });

  it("posts a Slack quota message when monthly quota is exceeded first time", async () => {
    vi.mocked(checkAccess).mockResolvedValue({ allowed: true });
    vi.mocked(checkBudget).mockResolvedValue({
      allowed: false,
      reason: "Monthly cost limit exceeded",
      action: "block",
      usageCostCents: 2005,
      quotaCostCents: 2000,
    });
    vi.mocked(claimQuotaExceededNotice).mockResolvedValue(true);

    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const payload = {
      event_id: "EvQuota01",
      event: {
        user: "U123",
        channel: "D456",
        text: "hello",
      },
    };

    const response = await app.request("http://test/webhooks/slack/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Slack-Request-Timestamp": "12345",
        "X-Slack-Signature": "v0=fake",
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const text = getFirstPostedSlackText(fetchMock);
    expect(text).toContain("monthly usage limit");
    expect(text).toContain("$20.00");
  });

  it("returns Telegram quota message once and suppresses repeats in same month", async () => {
    vi.mocked(checkAccess).mockResolvedValue({ allowed: true });
    vi.mocked(checkBudget).mockResolvedValue({
      allowed: false,
      reason: "Monthly cost limit exceeded",
      action: "block",
      usageCostCents: 2010,
      quotaCostCents: 2000,
    });
    vi.mocked(claimQuotaExceededNotice).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const app = createWebhookRoutes(baseConfig, openclawStub as never);
    const update = {
      update_id: 444,
      message: {
        message_id: 102,
        from: { id: 999, first_name: "Quota" },
        chat: { id: 999, type: "private" },
        text: "hello",
      },
    };

    const first = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "tg-secret",
      },
      body: JSON.stringify(update),
    });

    expect(first.status).toBe(200);
    await expect(first.json()).resolves.toEqual({
      method: "sendMessage",
      chat_id: 999,
      text: expect.stringContaining("monthly usage limit"),
    });

    const second = await app.request("http://test/webhooks/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "tg-secret",
      },
      body: JSON.stringify({
        ...update,
        update_id: 445,
      }),
    });
    expect(second.status).toBe(200);
    await expect(second.json()).resolves.toEqual({ ok: true, quota_exceeded: true });
  });
});
