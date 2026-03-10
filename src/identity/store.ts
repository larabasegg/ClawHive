/**
 * Canonical identity store — users, identities, channel links.
 */

import { getPool } from "../db.js";
import { nanoid } from "nanoid";

// ── Types ──

export type UserStatus = "pending" | "approved" | "suspended";

export interface User {
  id: string;
  status: UserStatus;
  created_at: number;
}

export interface ChannelLink {
  id: number;
  user_id: string;
  channel: string;
  channel_user_id: string;
  created_at: number;
}

export class ChannelLinkConflictError extends Error {
  existingUserId: string;

  constructor(channel: string, channelUserId: string, existingUserId: string) {
    super(`Channel link already belongs to another user: ${channel}:${channelUserId}`);
    this.name = "ChannelLinkConflictError";
    this.existingUserId = existingUserId;
  }
}

type Queryable = {
  query: (sql: string, params?: unknown[]) => Promise<{ rowCount?: number; rows: unknown[] }>;
};

// ── User CRUD ──

/**
 * Find or create a user by OIDC identity (provider + subject).
 * Returns the canonical user_id and whether it was newly created.
 */
export async function findOrCreateUserByIdentity(
  provider: string,
  providerSubject: string,
): Promise<{ userId: string; created: boolean }> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Fast path: identity already exists.
    const existing = await client.query(
      "SELECT user_id FROM user_identities WHERE provider = $1 AND provider_subject = $2 FOR UPDATE",
      [provider, providerSubject],
    );
    if (existing.rows[0]) {
      await client.query("COMMIT");
      return { userId: existing.rows[0].user_id as string, created: false };
    }

    // Create user + identity in one transaction.
    const userId = `usr_${nanoid(12)}`;
    const now = Date.now();
    await client.query("INSERT INTO users (id, status, created_at) VALUES ($1, 'pending', $2)", [
      userId,
      now,
    ]);
    const identityInsert = await client.query(
      `INSERT INTO user_identities (user_id, provider, provider_subject, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (provider, provider_subject)
       DO UPDATE SET provider = EXCLUDED.provider
       RETURNING user_id`,
      [userId, provider, providerSubject, now],
    );

    const resolvedUserId = identityInsert.rows[0]?.user_id as string | undefined;
    if (!resolvedUserId) {
      throw new Error("Failed to resolve user identity");
    }

    // If another transaction won the identity race, remove the provisional user.
    if (resolvedUserId !== userId) {
      await client.query("DELETE FROM users WHERE id = $1", [userId]);
      await client.query("COMMIT");
      return { userId: resolvedUserId, created: false };
    }

    await client.query("COMMIT");
    return { userId, created: true };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Get a user by ID.
 */
export async function getUserById(userId: string): Promise<User | null> {
  const pool = getPool();
  const result = await pool.query("SELECT id, status, created_at FROM users WHERE id = $1", [
    userId,
  ]);
  return (result.rows[0] as User) ?? null;
}

/**
 * List all users (paginated).
 */
export async function listUsers(limit = 100, offset = 0): Promise<User[]> {
  const pool = getPool();
  const result = await pool.query(
    "SELECT id, status, created_at FROM users ORDER BY created_at DESC LIMIT $1 OFFSET $2",
    [limit, offset],
  );
  return result.rows as User[];
}

/**
 * Count total users.
 */
export async function countUsers(): Promise<number> {
  const pool = getPool();
  const result = await pool.query("SELECT COUNT(*) as count FROM users");
  return parseInt(result.rows[0].count as string, 10);
}

export async function getUserStatus(userId: string): Promise<UserStatus> {
  const pool = getPool();
  const result = await pool.query("SELECT status FROM users WHERE id = $1", [userId]);
  return (result.rows[0]?.status as UserStatus) ?? "pending";
}

export async function setUserStatus(userId: string, status: UserStatus): Promise<void> {
  const pool = getPool();
  await pool.query("UPDATE users SET status = $1 WHERE id = $2", [status, userId]);
}

export async function touchUser(userId: string, displayName?: string): Promise<void> {
  const pool = getPool();
  const now = Date.now();
  if (displayName) {
    await pool.query(
      "UPDATE users SET last_active_at = $1, display_name = COALESCE(NULLIF($2, ''), display_name) WHERE id = $3",
      [now, displayName, userId],
    );
  } else {
    await pool.query("UPDATE users SET last_active_at = $1 WHERE id = $2", [now, userId]);
  }
}

// ── Channel Links ──

/**
 * Link a channel identity to a canonical user.
 * If the link already belongs to another user, throws ChannelLinkConflictError.
 */
export async function linkChannel(
  userId: string,
  channel: string,
  channelUserId: string,
): Promise<void> {
  await linkChannelWithQueryable(getPool(), userId, channel, channelUserId);
}

export async function linkChannelWithQueryable(
  queryable: Queryable,
  userId: string,
  channel: string,
  channelUserId: string,
): Promise<void> {
  const now = Date.now();
  const insertResult = await queryable.query(
    `INSERT INTO channel_links (user_id, channel, channel_user_id, created_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (channel, channel_user_id) DO NOTHING`,
    [userId, channel, channelUserId, now],
  );

  if ((insertResult.rowCount ?? 0) > 0) {
    return;
  }

  const existing = await queryable.query(
    "SELECT user_id FROM channel_links WHERE channel = $1 AND channel_user_id = $2",
    [channel, channelUserId],
  );

  const existingRow = existing.rows[0] as { user_id?: string } | undefined;
  const existingUserId = existingRow?.user_id ?? null;
  if (!existingUserId || existingUserId === userId) {
    return;
  }

  throw new ChannelLinkConflictError(channel, channelUserId, existingUserId);
}

/**
 * Resolve channel + channel_user_id to canonical user_id.
 */
export async function getUserIdByChannel(
  channel: string,
  channelUserId: string,
): Promise<string | null> {
  const pool = getPool();
  const result = await pool.query(
    "SELECT user_id FROM channel_links WHERE channel = $1 AND channel_user_id = $2",
    [channel, channelUserId],
  );
  return (result.rows[0]?.user_id as string) ?? null;
}

/**
 * Unlink a channel identity.
 */
export async function unlinkChannel(channel: string, channelUserId: string): Promise<boolean> {
  const pool = getPool();
  const result = await pool.query(
    "DELETE FROM channel_links WHERE channel = $1 AND channel_user_id = $2",
    [channel, channelUserId],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * List all channel links for a user.
 */
export async function getChannelLinksForUser(userId: string): Promise<ChannelLink[]> {
  const pool = getPool();
  const result = await pool.query(
    "SELECT id, user_id, channel, channel_user_id, created_at FROM channel_links WHERE user_id = $1 ORDER BY created_at",
    [userId],
  );
  return result.rows as ChannelLink[];
}
