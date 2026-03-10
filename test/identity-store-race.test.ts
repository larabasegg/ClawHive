import { beforeEach, describe, expect, it, vi } from "vitest";

type Mode = "created" | "race_lost";

let mode: Mode = "created";
const queryMock = vi.fn(async (sql: string, params?: unknown[]) => {
  if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") {
    return { rows: [], rowCount: 0 };
  }

  if (sql.includes("SELECT user_id FROM user_identities")) {
    return { rows: [] };
  }

  if (sql.includes("INSERT INTO users")) {
    return { rows: [], rowCount: 1 };
  }

  if (sql.includes("INSERT INTO user_identities")) {
    if (mode === "race_lost") {
      return { rows: [{ user_id: "usr_existing" }], rowCount: 1 };
    }
    return { rows: [{ user_id: params?.[0] as string }], rowCount: 1 };
  }

  if (sql.includes("DELETE FROM users")) {
    return { rows: [], rowCount: 1 };
  }

  throw new Error(`Unexpected SQL in test: ${sql}`);
});

const client = {
  query: queryMock,
  release: vi.fn(),
};

vi.mock("../src/db.js", () => ({
  getPool: () => ({
    connect: async () => client,
  }),
}));

import { findOrCreateUserByIdentity } from "../src/identity/store.js";

describe("findOrCreateUserByIdentity race handling", () => {
  beforeEach(() => {
    mode = "created";
    queryMock.mockClear();
    client.release.mockClear();
  });

  it("creates a new user when no identity conflict exists", async () => {
    const result = await findOrCreateUserByIdentity("slack", "U123");
    expect(result.created).toBe(true);
    expect(result.userId.startsWith("usr_")).toBe(true);
  });

  it("returns existing user and deletes provisional user when race is lost", async () => {
    mode = "race_lost";
    const result = await findOrCreateUserByIdentity("slack", "U123");
    expect(result).toEqual({ userId: "usr_existing", created: false });
    expect(queryMock.mock.calls.some(([sql]) => String(sql).includes("DELETE FROM users"))).toBe(
      true,
    );
  });
});
