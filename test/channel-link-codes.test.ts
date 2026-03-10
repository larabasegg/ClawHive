import { beforeEach, describe, expect, it, vi } from "vitest";

type LinkCodeRow = {
  code: string;
  user_id: string;
  expires_at: number;
  used_at: number | null;
  created_at: number;
};

const codeRows = new Map<string, LinkCodeRow>();
let insertCollisionCount = 0;

const queryMock = vi.fn(async (sql: string, params?: unknown[]) => {
  if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes("INSERT INTO channel_link_codes")) {
    if (insertCollisionCount > 0) {
      insertCollisionCount -= 1;
      const err = new Error("duplicate key value violates unique constraint");
      (err as Error & { code?: string }).code = "23505";
      throw err;
    }
    const row: LinkCodeRow = {
      code: params?.[0] as string,
      user_id: params?.[1] as string,
      expires_at: params?.[2] as number,
      used_at: null,
      created_at: params?.[3] as number,
    };
    codeRows.set(row.code, row);
    return { rows: [], rowCount: 1 };
  }

  if (
    sql.includes("SELECT code, user_id, expires_at, used_at, created_at FROM channel_link_codes")
  ) {
    const row = codeRows.get(params?.[0] as string);
    return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
  }

  if (sql.includes("UPDATE channel_link_codes SET used_at = $2 WHERE code = $1")) {
    const row = codeRows.get(params?.[0] as string);
    if (row) {
      row.used_at = params?.[1] as number;
    }
    return { rows: [], rowCount: row ? 1 : 0 };
  }

  throw new Error(`Unexpected SQL in test: ${sql}`);
});

const client = {
  query: queryMock,
  release: vi.fn(),
};

const pool = {
  query: queryMock,
  connect: vi.fn(async () => client),
};

vi.mock("../src/db.js", () => ({
  getPool: () => pool,
}));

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
    linkChannel: vi.fn(async () => {}),
    linkChannelWithQueryable: vi.fn(async () => {}),
  };
});

import { ChannelLinkConflictError, linkChannelWithQueryable } from "../src/identity/store.js";
import { createLinkCode, extractLinkCode, redeemLinkCode } from "../src/identity/link-code.js";

describe("channel link codes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-03T12:00:00.000Z"));
    codeRows.clear();
    insertCollisionCount = 0;
    queryMock.mockClear();
    client.release.mockClear();
    pool.connect.mockClear();
    vi.mocked(linkChannelWithQueryable).mockReset();
    vi.mocked(linkChannelWithQueryable).mockResolvedValue();
  });

  it("extracts prefixed and bare link codes", () => {
    expect(extractLinkCode("link: LINK-ABC123")).toBe("LINK-ABC123");
    expect(extractLinkCode("LINK-Z9Y8X7")).toBe("LINK-Z9Y8X7");
    expect(extractLinkCode("hello there")).toBeNull();
  });

  it("creates a short-lived single-use code", async () => {
    const created = await createLinkCode("usr_123");

    expect(created.code).toMatch(/^LINK-[A-Z0-9]{6}$/);
    expect(created.user_id).toBe("usr_123");
    expect(created.expires_at).toBe(Date.now() + 10 * 60 * 1000);
    expect(created.used_at).toBeNull();
    expect(codeRows.get(created.code)).toEqual(created);
  });

  it("retries code generation when an insert collides", async () => {
    insertCollisionCount = 1;

    const created = await createLinkCode("usr_123");

    expect(created.code).toMatch(/^LINK-[A-Z0-9]{6}$/);
    expect(
      queryMock.mock.calls.filter(([sql]) => sql.includes("INSERT INTO channel_link_codes")),
    ).toHaveLength(2);
  });

  it("redeems a valid code and links the new channel", async () => {
    const created = await createLinkCode("usr_123");

    const result = await redeemLinkCode(created.code, "telegram", "42");

    expect(result).toEqual({ redeemed: true, userId: "usr_123" });
    expect(linkChannelWithQueryable).toHaveBeenCalledWith(client, "usr_123", "telegram", "42");
    expect(codeRows.get(created.code)?.used_at).toBe(Date.now());
  });

  it("rejects expired codes", async () => {
    const created = await createLinkCode("usr_123", {
      expiresAt: Date.now() - 1,
    });

    const result = await redeemLinkCode(created.code, "telegram", "42");

    expect(result).toEqual({ redeemed: false, reason: "expired" });
    expect(linkChannelWithQueryable).not.toHaveBeenCalled();
  });

  it("rejects already used codes", async () => {
    const created = await createLinkCode("usr_123");
    codeRows.get(created.code)!.used_at = Date.now() - 5_000;

    const result = await redeemLinkCode(created.code, "telegram", "42");

    expect(result).toEqual({ redeemed: false, reason: "already_used" });
    expect(linkChannelWithQueryable).not.toHaveBeenCalled();
  });

  it("returns conflict when the channel belongs to another user", async () => {
    const created = await createLinkCode("usr_123");
    vi.mocked(linkChannelWithQueryable).mockRejectedValue(
      new ChannelLinkConflictError("telegram", "42", "usr_other"),
    );

    const result = await redeemLinkCode(created.code, "telegram", "42");

    expect(result).toEqual({
      redeemed: false,
      reason: "conflict",
      existingUserId: "usr_other",
    });
  });

  it("returns invalid for unknown codes", async () => {
    const result = await redeemLinkCode("LINK-NOPE00", "telegram", "42");

    expect(result).toEqual({ redeemed: false, reason: "invalid" });
  });
});
