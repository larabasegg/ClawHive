/**
 * Tenant access gate — checks status and handles invite code redemption.
 * Called from webhook handlers after resolveTenant(), before checkBudget().
 */

import type { ResolvedTenant } from "./resolve.js";
import { extractInviteCode, validateAndRedeem } from "./invite.js";
import { logAuditEvent } from "../security/audit.js";
import { getLogger } from "../observability/logger.js";

export type AccessDecision =
  | { allowed: true; inviteRedeemed?: boolean }
  | { allowed: false; reason: string; isPending: boolean };

export async function checkAccess(
  tenant: ResolvedTenant,
  messageText: string,
  channel: string,
): Promise<AccessDecision> {
  const log = getLogger();

  if (tenant.status === "approved") {
    return { allowed: true };
  }

  if (tenant.status === "suspended") {
    log.info({ userId: tenant.userId, channel }, "Suspended tenant rejected");
    await logAuditEvent({
      tenant_id: tenant.userId,
      action: "access_rejected",
      resource: channel,
      outcome: "deny",
      detail: "suspended",
    });
    return { allowed: false, reason: "Account suspended", isPending: false };
  }

  // Status is "pending" — check for invite code in the message
  const code = extractInviteCode(messageText);
  if (code) {
    const result = await validateAndRedeem(code, tenant.userId);
    if (result.redeemed) {
      log.info({ userId: tenant.userId, code, channel }, "Tenant approved via invite code");
      await logAuditEvent({
        tenant_id: tenant.userId,
        action: "invite_redeemed",
        resource: channel,
        outcome: "allow",
        detail: code,
      });
      return { allowed: true, inviteRedeemed: true };
    }

    log.info(
      { userId: tenant.userId, code, reason: result.reason, channel },
      "Invalid invite code attempt",
    );
    await logAuditEvent({
      tenant_id: tenant.userId,
      action: "invite_failed",
      resource: channel,
      outcome: "deny",
      detail: `code=${code}; reason=${result.reason}`,
    });
    return { allowed: false, reason: result.reason ?? "Invalid invite code", isPending: true };
  }

  // No invite code provided
  return {
    allowed: false,
    reason:
      "Thanks for reaching out! Your access is pending approval. If you have an invite code, just paste it here. Otherwise, an admin will review your request and you'll be able to start once approved.",
    isPending: true,
  };
}
