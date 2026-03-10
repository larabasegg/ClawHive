import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/identity/store.js", () => {
  class ChannelLinkConflictError extends Error {
    existingUserId: string;

    constructor(channel: string, channelUserId: string, existingUserId: string) {
      super(`Channel link already belongs to another user: ${channel}:${channelUserId}`);
      this.name = "ChannelLinkConflictError";
      this.existingUserId = existingUserId;
    }
  }

  return {
    ChannelLinkConflictError,
    getUserById: vi.fn(),
    getChannelLinksForUser: vi.fn().mockResolvedValue([]),
    linkChannel: vi.fn(),
    unlinkChannel: vi.fn().mockResolvedValue(true),
  };
});

import { ChannelLinkConflictError, linkChannel } from "../src/identity/store.js";
import { tenantRoutes } from "../src/router/routes/tenant.js";

function buildApp() {
  const app = new Hono();
  app.use("/api/v1/*", async (c, next) => {
    c.set("claims", {
      sub: "usr_test",
      role: "tenant",
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    await next();
  });
  app.route("/api/v1", tenantRoutes);
  return app;
}

describe("tenant link security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 409 when link belongs to another user", async () => {
    vi.mocked(linkChannel).mockRejectedValue(
      new ChannelLinkConflictError("slack", "U123", "usr_other"),
    );

    const app = buildApp();
    const response = await app.request("http://test/api/v1/tenant/links", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel: "slack", channel_user_id: "U123" }),
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: "Channel link already belongs to another user",
    });
  });

  it("links channel when ownership is valid", async () => {
    vi.mocked(linkChannel).mockResolvedValue();

    const app = buildApp();
    const response = await app.request("http://test/api/v1/tenant/links", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel: "telegram", channel_user_id: "42" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });
});
