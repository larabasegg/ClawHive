/**
 * Self-service cross-channel link codes.
 */

import { randomBytes } from "node:crypto";
import { getPool } from "../db.js";
import { ChannelLinkConflictError, linkChannelWithQueryable } from "./store.js";

export interface ChannelLinkCode {
  code: string;
  user_id: string;
  expires_at: number;
  used_at: number | null;
  created_at: number;
}

export type LinkCodeRedeemResult =
  | { redeemed: true; userId: string }
  | {
      redeemed: false;
      reason: "invalid" | "expired" | "already_used" | "conflict";
      existingUserId?: string;
    };

const LINK_CODE_PREFIX = "link:";
const LINK_CODE_TTL_MS = 10 * 60 * 1000;
const LINK_CODE_PATTERN = /^LINK-[A-Z0-9]{6}$/;
const MAX_CREATE_RETRIES = 5;

function generateLinkCode(): string {
  return `LINK-${randomBytes(4).toString("hex").toUpperCase().slice(0, 6)}`;
}

export function extractLinkCode(text: string): string | null {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  if (lower.startsWith(LINK_CODE_PREFIX)) {
    const code = trimmed.slice(LINK_CODE_PREFIX.length).trim().toUpperCase();
    return LINK_CODE_PATTERN.test(code) ? code : null;
  }

  const bare = trimmed.toUpperCase();
  return LINK_CODE_PATTERN.test(bare) ? bare : null;
}

export async function createLinkCode(
  userId: string,
  opts?: { expiresAt?: number },
): Promise<ChannelLinkCode> {
  const pool = getPool();
  const createdAt = Date.now();
  const expiresAt = opts?.expiresAt ?? createdAt + LINK_CODE_TTL_MS;
  let lastError: unknown;

  for (let attempt = 0; attempt < MAX_CREATE_RETRIES; attempt += 1) {
    const code = generateLinkCode();
    try {
      await pool.query(
        "INSERT INTO channel_link_codes (code, user_id, expires_at, created_at) VALUES ($1, $2, $3, $4)",
        [code, userId, expiresAt, createdAt],
      );

      return {
        code,
        user_id: userId,
        expires_at: expiresAt,
        used_at: null,
        created_at: createdAt,
      };
    } catch (err) {
      if ((err as { code?: string } | null)?.code === "23505") {
        lastError = err;
        continue;
      }
      throw err;
    }
  }

  throw lastError ?? new Error("Failed to generate unique link code");
}

export async function redeemLinkCode(
  code: string,
  channel: string,
  channelUserId: string,
): Promise<LinkCodeRedeemResult> {
  const pool = getPool();
  const now = Date.now();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query(
      "SELECT code, user_id, expires_at, used_at, created_at FROM channel_link_codes WHERE code = $1 FOR UPDATE",
      [code],
    );
    const row = result.rows[0] as ChannelLinkCode | undefined;

    if (!row) {
      await client.query("ROLLBACK");
      return { redeemed: false, reason: "invalid" };
    }

    if (row.used_at) {
      await client.query("ROLLBACK");
      return { redeemed: false, reason: "already_used" };
    }

    if (row.expires_at < now) {
      await client.query("ROLLBACK");
      return { redeemed: false, reason: "expired" };
    }

    try {
      await linkChannelWithQueryable(client, row.user_id, channel, channelUserId);
    } catch (err) {
      if (err instanceof ChannelLinkConflictError) {
        await client.query("ROLLBACK");
        return {
          redeemed: false,
          reason: "conflict",
          existingUserId: err.existingUserId,
        };
      }
      throw err;
    }

    await client.query("UPDATE channel_link_codes SET used_at = $2 WHERE code = $1", [code, now]);
    await client.query("COMMIT");
    return { redeemed: true, userId: row.user_id };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
