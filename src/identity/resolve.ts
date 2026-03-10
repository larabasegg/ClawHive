/**
 * Tenant resolution — maps channel + channel_user_id to canonical user and OpenClaw agent ID.
 */

import { createHash } from "node:crypto";
import {
  ChannelLinkConflictError,
  getUserIdByChannel,
  findOrCreateUserByIdentity,
  linkChannel,
  getUserStatus,
  setUserStatus,
} from "./store.js";
import type { UserStatus } from "./store.js";
import { getLogger } from "../observability/logger.js";

export interface ResolvedTenant {
  userId: string;
  agentId: string;
  status: UserStatus;
  isNew: boolean;
}

/**
 * Derive a stable OpenClaw agent ID from a canonical user ID.
 * This keeps one tenant pinned to one agent across all channels.
 */
export function deriveAgentId(userId: string): string {
  const hash = createHash("sha256").update(userId).digest("hex").slice(0, 12);
  return `u-${hash}`;
}

/**
 * Resolve a channel message sender to a canonical user + OpenClaw agent.
 *
 * Flow:
 * 1. Look up existing channel link.
 * 2. If not found, auto-provision user + link.
 * 3. Derive agent ID from user ID.
 */
export async function resolveTenant(
  channel: string,
  channelUserId: string,
  _options?: { autoApprove?: boolean },
): Promise<ResolvedTenant> {
  const log = getLogger();

  // 1. Check existing link
  const existingUserId = await getUserIdByChannel(channel, channelUserId);
  if (existingUserId) {
    const status = await getUserStatus(existingUserId);
    return {
      userId: existingUserId,
      agentId: deriveAgentId(existingUserId),
      status,
      isNew: false,
    };
  }

  // 2. Auto-provision: create user with channel as identity provider
  const { userId } = await findOrCreateUserByIdentity(channel, channelUserId);
  try {
    await linkChannel(userId, channel, channelUserId);
  } catch (err) {
    if (err instanceof ChannelLinkConflictError) {
      const status = await getUserStatus(err.existingUserId);
      return {
        userId: err.existingUserId,
        agentId: deriveAgentId(err.existingUserId),
        status,
        isNew: false,
      };
    }
    throw err;
  }

  let status: UserStatus = "pending";
  if (_options?.autoApprove) {
    await setUserStatus(userId, "approved");
    status = "approved";
  }

  log.info({ channel, channelUserId, userId, status }, "Auto-provisioned new tenant");

  return {
    userId,
    agentId: deriveAgentId(userId),
    status,
    isNew: true,
  };
}
