/**
 * Invite code management — create, validate, redeem, list, revoke.
 */

import { randomBytes } from "node:crypto";
import { getPool } from "../db.js";
import { getLogger } from "../observability/logger.js";

export interface InviteCode {
  code: string;
  max_uses: number;
  uses: number;
  expires_at: number | null;
  created_by: string | null;
  created_at: number;
}

export interface RedeemResult {
  redeemed: boolean;
  reason?: string;
}

const INVITE_PREFIX = "invite:";

export function extractInviteCode(text: string): string | null {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();

  if (lower.startsWith(INVITE_PREFIX)) {
    const code = trimmed.slice(INVITE_PREFIX.length).trim().toUpperCase();
    return code.length >= 4 ? code : null;
  }

  // Bare code: accept 8-char hex strings (the format createInviteCode generates)
  const bare = trimmed.toUpperCase();
  if (/^[A-F0-9]{8}$/.test(bare)) {
    return bare;
  }

  return null;
}

/**
 * Atomically validate and redeem an invite code for a user.
 * Sets user status to 'approved' on success.
 */
export async function validateAndRedeem(code: string, userId: string): Promise<RedeemResult> {
  const log = getLogger();
  const pool = getPool();
  const now = Date.now();

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const result = await client.query(
      "SELECT code, max_uses, uses, expires_at FROM invite_codes WHERE code = $1 FOR UPDATE",
      [code],
    );

    const row = result.rows[0] as
      | { code: string; max_uses: number; uses: number; expires_at: number | null }
      | undefined;

    if (!row) {
      await client.query("ROLLBACK");
      return { redeemed: false, reason: "Invalid invite code" };
    }

    if (row.expires_at && row.expires_at < now) {
      await client.query("ROLLBACK");
      return { redeemed: false, reason: "Invite code has expired" };
    }

    if (row.uses >= row.max_uses) {
      await client.query("ROLLBACK");
      return { redeemed: false, reason: "Invite code has been fully used" };
    }

    await client.query("UPDATE invite_codes SET uses = uses + 1 WHERE code = $1", [code]);
    await client.query("UPDATE users SET status = 'approved' WHERE id = $1", [userId]);
    await client.query("COMMIT");

    log.info({ code, userId }, "Invite code redeemed");
    return { redeemed: true };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function createInviteCode(opts: {
  maxUses?: number;
  expiresAt?: number | null;
  createdBy?: string;
}): Promise<InviteCode> {
  const pool = getPool();
  const code = randomBytes(4).toString("hex").toUpperCase();
  const now = Date.now();
  const maxUses = opts.maxUses ?? 1;

  await pool.query(
    "INSERT INTO invite_codes (code, max_uses, uses, expires_at, created_by, created_at) VALUES ($1, $2, 0, $3, $4, $5)",
    [code, maxUses, opts.expiresAt ?? null, opts.createdBy ?? null, now],
  );

  return {
    code,
    max_uses: maxUses,
    uses: 0,
    expires_at: opts.expiresAt ?? null,
    created_by: opts.createdBy ?? null,
    created_at: now,
  };
}

export async function listInviteCodes(): Promise<InviteCode[]> {
  const pool = getPool();
  const result = await pool.query(
    "SELECT code, max_uses, uses, expires_at, created_by, created_at FROM invite_codes ORDER BY created_at DESC",
  );
  return result.rows as InviteCode[];
}

export async function revokeInviteCode(code: string): Promise<boolean> {
  const pool = getPool();
  const result = await pool.query("DELETE FROM invite_codes WHERE code = $1", [code]);
  return (result.rowCount ?? 0) > 0;
}
