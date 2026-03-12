/**
 * Webhook ingress routes — Slack, WhatsApp (Twilio), Telegram.
 *
 * Path C architecture: Router governs inbound, OpenClaw owns outbound.
 *
 * Pipeline: verify → dedupe → injection check → resolve tenant → quota → ack 200 → async forward to OpenClaw.
 * OpenClaw handles LLM interaction and reply delivery natively (formatting, media, streaming, retries).
 */

import { Hono } from "hono";
import type { Config } from "../../config.js";
import type { OpenClawClient } from "../../openclaw/client.js";
import {
  verifySlackSignature,
  verifyTwilioSignature,
  verifyTelegramSecret,
} from "../../security/verify.js";
import { claimEventDedupe } from "../middleware/dedupe.js";
import { resolveTenant } from "../../identity/resolve.js";
import { detectInjection } from "../../security/injection.js";
import { logAuditEvent } from "../../security/audit.js";
import { checkBudget, claimQuotaExceededNotice, recordUsage } from "../../quota/governor.js";
import { checkAccess } from "../../identity/access.js";
import {
  createLinkCode,
  extractLinkCode,
  redeemLinkCode,
  type LinkCodeRedeemResult,
} from "../../identity/link-code.js";
import { touchUser } from "../../identity/store.js";
import { getLogger } from "../../observability/logger.js";
import { estimateTokens } from "../../openclaw/client.js";
import { prepareUsageCapture } from "../../openclaw/session-usage.js";
import {
  countRequest,
  countTenantRequest,
  countForward,
  countDedupe,
  countQuotaBlock,
  countInjectionDetected,
} from "../../observability/metrics.js";
import { validateCommand, validateNetworkAccess } from "../../security/policy.js";
import { detectKeyPattern } from "../../security/credentials.js";

export function createWebhookRoutes(config: Config, openclaw: OpenClawClient) {
  const app = new Hono();
  const log = getLogger();

  const selectRuntimeRoute = (
    tenant: { agentId: string },
    channel: string,
    channelUserId: string,
  ) => {
    return {
      agentId: tenant.agentId,
      sessionKey: `agent:${tenant.agentId}:${channel}:direct:${channelUserId}`,
    };
  };

  const extractDisplayName = (from: Record<string, unknown> | undefined): string => {
    if (!from) return "";
    const first = typeof from.first_name === "string" ? from.first_name : "";
    const last = typeof from.last_name === "string" ? from.last_name : "";
    const full = [first, last].filter(Boolean).join(" ");
    return full || (typeof from.username === "string" ? from.username : "");
  };

  const extractTelegramContext = (
    update: Record<string, unknown>,
  ): { userId: string; text: string; displayName: string } => {
    const message = (update.message ??
      update.channel_post ??
      update.edited_message ??
      update.edited_channel_post) as Record<string, unknown> | undefined;
    if (message) {
      const from = message.from as Record<string, unknown> | undefined;
      return {
        userId: String(from?.id ?? ""),
        text: (message.text as string) ?? (message.caption as string) ?? "",
        displayName: extractDisplayName(from),
      };
    }

    const callbackQuery = update.callback_query as Record<string, unknown> | undefined;
    if (callbackQuery) {
      const from = callbackQuery.from as Record<string, unknown> | undefined;
      return {
        userId: String(from?.id ?? ""),
        text: (callbackQuery.data as string) ?? "",
        displayName: extractDisplayName(from),
      };
    }

    return { userId: "", text: "", displayName: "" };
  };

  /**
   * Check injection policy. Returns true if message should be blocked.
   */
  const checkInjection = async (
    text: string,
    channel: string,
    tenantId: string | null,
  ): Promise<boolean> => {
    if (!detectInjection(text)) return false;
    countInjectionDetected();

    await logAuditEvent({
      tenant_id: tenantId,
      action: "injection_detected",
      resource: channel,
      outcome: config.injectionPolicy === "block" ? "deny" : "allow",
      detail: text.slice(0, 200),
    });

    if (config.injectionPolicy === "block") {
      log.warn({ channel, tenantId }, "Prompt injection detected — blocked");
      return true;
    }

    log.warn({ channel, tenantId }, "Prompt injection detected — forwarding (warn mode)");
    return false;
  };

  const sendSlackText = (channelId: string, text: string) => {
    const token = process.env.SLACK_BOT_TOKEN?.trim();
    if (!token || !channelId || !text) return;

    void (async () => {
      try {
        const res = await fetch("https://slack.com/api/chat.postMessage", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=utf-8",
          },
          body: JSON.stringify({
            channel: channelId,
            text,
          }),
        });
        if (!res.ok) {
          log.warn({ channelId, status: res.status }, "Failed to send Slack onboarding message");
          return;
        }
        const payload = (await res.json().catch(() => ({}))) as { ok?: boolean };
        if (!payload.ok) {
          log.warn({ channelId, payload }, "Slack API rejected onboarding message");
        }
      } catch (err) {
        log.warn({ err, channelId }, "Failed to send Slack onboarding message");
      }
    })();
  };

  const formatUsd = (cents: number | undefined): string => {
    const normalized = typeof cents === "number" && Number.isFinite(cents) ? cents : 0;
    return `$${(normalized / 100).toFixed(2)}`;
  };

  const formatQuotaResetDate = (resetAtMs: number | undefined): string => {
    if (typeof resetAtMs !== "number" || !Number.isFinite(resetAtMs)) {
      return "the first day of next month";
    }
    return new Date(resetAtMs).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  };

  const getQuotaExceededMessage = (budget: {
    reason: string;
    usageCostCents?: number;
    quotaCostCents?: number;
    resetAtMs?: number;
  }): string => {
    const limit = formatUsd(budget.quotaCostCents);
    const used = formatUsd(budget.usageCostCents);
    const resetDate = formatQuotaResetDate(budget.resetAtMs);
    if (budget.reason.toLowerCase().includes("monthly cost")) {
      return `You've reached your monthly usage limit (${limit}). Current usage this month is ${used}. Your limit resets on ${resetDate}. Please contact your administrator if you need a higher limit.`;
    }
    return `Your request is temporarily blocked due to your usage policy (${budget.reason}). Please try again later or contact your administrator.`;
  };

  const renderTwilioMessage = (text: string): string => {
    const escaped = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escaped}</Message></Response>`;
  };

  const isLinkCommand = (text: string): boolean => text.trim().toLowerCase() === "/link";

  const isSlackDirectMessage = (event: Record<string, unknown> | undefined): boolean => {
    if (!event) return false;
    if (event.channel_type === "im") return true;
    return typeof event.channel === "string" && event.channel.startsWith("D");
  };

  const getLinkCodeMessage = (code: string): string =>
    `Send \`link: ${code}\` from the other channel you want to attach. This code expires in 10 minutes and can only be used once.`;

  const getLinkRedemptionMessage = (result: LinkCodeRedeemResult): string => {
    if (result.redeemed) {
      return "This channel is now linked to your existing account. Send me a message to continue.";
    }

    switch (result.reason) {
      case "expired":
        return "That link code has expired. Generate a fresh `/link` code from one of your approved channels and try again.";
      case "already_used":
        return "That link code has already been used. Generate a fresh `/link` code from one of your approved channels and try again.";
      case "conflict":
        return "This channel is already linked to another account. Ask an admin if you need help moving it.";
      case "invalid":
      default:
        return "That link code is invalid. Generate a fresh `/link` code from one of your approved channels and try again.";
    }
  };

  const slackLinkDmOnlyMessage =
    "For security, use `/link` and redeem link codes only in a direct message with the bot.";
  const telegramLinkPrivateOnlyMessage =
    "For security, use /link and redeem link codes only in a private chat with the bot.";

  const getLinkAuditDetail = (result: LinkCodeRedeemResult): string =>
    result.redeemed ? "linked" : `reason=${result.reason}`;

  const extractTelegramChat = (
    update: Record<string, unknown>,
  ): Record<string, unknown> | undefined => {
    const message = update.message as Record<string, unknown> | undefined;
    const channelPost = update.channel_post as Record<string, unknown> | undefined;
    const editedMessage = update.edited_message as Record<string, unknown> | undefined;
    const editedChannelPost = update.edited_channel_post as Record<string, unknown> | undefined;
    const callbackQuery = update.callback_query as Record<string, unknown> | undefined;
    const callbackMessage = callbackQuery?.message as Record<string, unknown> | undefined;

    return (
      (message?.chat as Record<string, unknown> | undefined) ??
      (channelPost?.chat as Record<string, unknown> | undefined) ??
      (editedMessage?.chat as Record<string, unknown> | undefined) ??
      (editedChannelPost?.chat as Record<string, unknown> | undefined) ??
      (callbackMessage?.chat as Record<string, unknown> | undefined)
    );
  };

  const extractTelegramChatId = (update: Record<string, unknown>): string | number | null => {
    const chat = extractTelegramChat(update);
    const chatId = chat?.id;
    if (typeof chatId === "string" || typeof chatId === "number") return chatId;
    return null;
  };

  const isTelegramPrivateChat = (update: Record<string, unknown>): boolean =>
    extractTelegramChat(update)?.type === "private";

  /**
   * Fire-and-forget: forward message to OpenClaw in the background.
   * OpenClaw handles LLM interaction and reply delivery natively.
   * Errors are logged but do not block the webhook response.
   */
  const fireAndForget = (opts: {
    channel: string;
    channelUserId: string;
    text: string;
    tenantId: string;
    agentId: string;
    sessionKey: string;
    isNew: boolean;
  }) => {
    const { channel, channelUserId, text, tenantId, agentId, sessionKey, isNew } = opts;

    void (async () => {
      try {
        await openclaw.ensurePeerBinding({
          channel,
          peerKind: "direct",
          peerId: channelUserId,
          agentId,
        });

        const result = await openclaw.forwardMessage({
          agentId,
          sessionKey,
          message: text,
          user: tenantId,
          metadata: { channel, channelUserId, isNew },
        });

        countForward(result.ok);

        if (result.ok && result.response) {
          const cmdCheck = validateCommand(result.response);
          if (!cmdCheck.allowed) {
            log.warn(
              { channel, tenantId, reason: cmdCheck.reason },
              "Policy: blocked command in response",
            );
            await logAuditEvent({
              tenant_id: tenantId,
              action: "policy_block",
              resource: channel,
              outcome: "deny",
              detail: cmdCheck.reason,
            });
          }
          const netCheck = validateNetworkAccess(result.response);
          if (!netCheck.allowed) {
            log.warn(
              { channel, tenantId, reason: netCheck.reason },
              "Policy: SSRF pattern in response",
            );
            await logAuditEvent({
              tenant_id: tenantId,
              action: "policy_block",
              resource: channel,
              outcome: "deny",
              detail: netCheck.reason,
            });
          }
          if (detectKeyPattern(result.response)) {
            log.warn({ channel, tenantId }, "Credential leak pattern detected in response");
            await logAuditEvent({
              tenant_id: tenantId,
              action: "credential_leak_detected",
              resource: channel,
              outcome: "deny",
            });
          }
        }

        if (result.ok) {
          const tokensUsed = result.usage?.totalTokens ?? estimateTokens(text);
          const costCents = (result.usage?.costDollars ?? 0) * 100;
          if (tokensUsed > 0) {
            await recordUsage(tenantId, tokensUsed, costCents);
          }
        }

        await logAuditEvent({
          tenant_id: tenantId,
          action: "message_forwarded",
          resource: channel,
          outcome: result.ok ? "allow" : "error",
          detail: result.ok ? undefined : result.error?.slice(0, 200),
        });

        if (!result.ok) {
          log.error({ channel, channelUserId, error: result.error }, "OpenClaw forward failed");
        }
      } catch (err) {
        log.error({ err, channel, channelUserId }, "Background forward error");
        await logAuditEvent({
          tenant_id: tenantId,
          action: "message_forwarded",
          resource: channel,
          outcome: "error",
          detail: String(err).slice(0, 200),
        }).catch(() => {});
      }
    })();
  };

  // ── Slack Events API ──
  app.post("/webhooks/slack/events", async (c) => {
    countRequest("slack");
    if (!config.slackSigningSecret) {
      return c.json({ error: "SLACK_SIGNING_SECRET not configured" }, 503);
    }

    const timestamp = c.req.header("X-Slack-Request-Timestamp") ?? "";
    const signature = c.req.header("X-Slack-Signature") ?? "";
    const rawBody = await c.req.text();

    if (!verifySlackSignature(config.slackSigningSecret, timestamp, signature, rawBody)) {
      return c.json({ error: "Invalid Slack signature" }, 401);
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return c.json({ error: "Invalid JSON payload" }, 400);
    }

    // URL verification challenge — must respond synchronously
    if (body.type === "url_verification") {
      return c.json({ challenge: body.challenge });
    }

    // Dedupe
    const eventId = (body.event_id as string) ?? "";
    const dedupeKey = eventId ? `dedupe:slack:${eventId}` : `dedupe:slack:${rawBody.slice(0, 64)}`;
    if (!(await claimEventDedupe(dedupeKey))) {
      countDedupe();
      return c.json({ ok: true, deduped: true });
    }

    // Extract sender for governance — drop bot messages and event subtypes
    // (regular user messages have no subtype; subtypes like message_changed,
    // bot_message, etc. are not user-originated and would cause duplicate processing)
    const event = body.event as Record<string, unknown> | undefined;
    if (event?.bot_id || event?.subtype) {
      return c.json({ ok: true });
    }

    const slackUserId = (event?.user as string) ?? "";
    const text = (event?.text as string) ?? "";
    const slackChannelId = typeof event?.channel === "string" ? event.channel : "";
    let tenantId: string | null = null;
    let agentId: string | null = null;
    let sessionKey: string | null = null;

    if (slackUserId) {
      const slackIsDm = isSlackDirectMessage(event);
      countTenantRequest(slackUserId);
      const linkCode = extractLinkCode(text);
      if (linkCode) {
        if (!slackIsDm) {
          sendSlackText(slackChannelId, slackLinkDmOnlyMessage);
          return c.json({ ok: true });
        }
        const result = await redeemLinkCode(linkCode, "slack", slackUserId);
        await logAuditEvent({
          tenant_id: result.redeemed ? result.userId : null,
          action: result.redeemed ? "link_code_redeemed" : "link_code_failed",
          resource: "slack",
          outcome: result.redeemed ? "allow" : "deny",
          detail: getLinkAuditDetail(result),
        });
        sendSlackText(slackChannelId, getLinkRedemptionMessage(result));
        return c.json({ ok: true });
      }

      if (text && (await checkInjection(text, "slack", null))) {
        return c.json({ ok: true });
      }

      const tenant = await resolveTenant("slack", slackUserId, {
        autoApprove: config.allowPublicRegister,
      });
      tenantId = tenant.userId;
      void touchUser(tenant.userId);

      const access = await checkAccess(tenant, text, "slack");
      if (!access.allowed) {
        const pendingRoute = selectRuntimeRoute(tenant, "slack", slackUserId);
        void (async () => {
          try {
            await openclaw.ensurePeerBinding({
              channel: "slack",
              peerKind: "direct",
              peerId: slackUserId,
              agentId: pendingRoute.agentId,
            });
          } catch (err) {
            log.warn(
              { slackUserId, agentId: pendingRoute.agentId, error: String(err).slice(0, 200) },
              "slack_pending_binding_failed",
            );
          }
        })();
        sendSlackText(slackChannelId, access.reason);
        return c.json({ ok: true });
      }

      if (isLinkCommand(text)) {
        if (!slackIsDm) {
          sendSlackText(slackChannelId, slackLinkDmOnlyMessage);
          return c.json({ ok: true });
        }
        const code = await createLinkCode(tenant.userId);
        await logAuditEvent({
          tenant_id: tenant.userId,
          action: "link_code_created",
          resource: "slack",
          outcome: "allow",
          detail: "issued",
        });
        sendSlackText(slackChannelId, getLinkCodeMessage(code.code));
        return c.json({ ok: true });
      }

      const budget = await checkBudget(tenant.userId);
      if (!budget.allowed) {
        countQuotaBlock();
        log.warn({ userId: tenant.userId, reason: budget.reason }, "Quota exceeded");
        if (await claimQuotaExceededNotice(tenant.userId)) {
          sendSlackText(slackChannelId, getQuotaExceededMessage(budget));
        }
        return c.json({ ok: true, quota_exceeded: true });
      }

      const route = selectRuntimeRoute(tenant, "slack", slackUserId);
      agentId = route.agentId;
      sessionKey = route.sessionKey;

      if (access.inviteRedeemed) {
        void (async () => {
          try {
            await openclaw.ensurePeerBinding({
              channel: "slack",
              peerKind: "direct",
              peerId: slackUserId,
              agentId: route.agentId,
            });
          } catch (err) {
            log.warn(
              { slackUserId, agentId: route.agentId, error: String(err).slice(0, 200) },
              "slack_invite_binding_failed",
            );
          }
        })();
        sendSlackText(
          slackChannelId,
          "Your invite code worked — you're all set! Send me a message to get started.",
        );
        return c.json({ ok: true });
      }
    }

    const ingressId = `slack:${eventId || Date.now()}`;
    log.info(
      {
        event: "slack_ingress_accepted",
        ingressId,
        eventId,
        tenantId,
        slackUserId: slackUserId || null,
      },
      "slack_ingress_accepted",
    );

    if (!slackUserId) {
      return c.json({ ok: true });
    }

    void (async () => {
      try {
        if (agentId) {
          await openclaw.ensurePeerBinding({
            channel: "slack",
            peerKind: "direct",
            peerId: slackUserId,
            agentId,
          });
        }

        const captureUsage =
          agentId && sessionKey
            ? await prepareUsageCapture(config.openclawStateDir, agentId, sessionKey)
            : null;

        const proxied = await openclaw.forwardSlackWebhookEvent({
          rawBody,
          headers: {
            "Content-Type": "application/json",
            "X-Slack-Request-Timestamp": timestamp,
            "X-Slack-Signature": signature,
          },
        });

        if (proxied.ok) {
          const sessionUsage = captureUsage ? await captureUsage() : null;
          if (sessionUsage && tenantId) {
            if (sessionUsage.displayName) {
              void touchUser(tenantId, sessionUsage.displayName);
            }
            if (sessionUsage.totalTokens > 0) {
              const costCents = sessionUsage.costDollars * 100;
              await recordUsage(tenantId, sessionUsage.totalTokens, costCents);
            }
          }
          log.info(
            {
              event: "slack_forward_succeeded",
              ingressId,
              tenantId,
              slackUserId: slackUserId || null,
              status: proxied.status,
              tokensUsed: sessionUsage?.totalTokens ?? 0,
              costCents: sessionUsage ? sessionUsage.costDollars * 100 : 0,
              usageSource: sessionUsage ? "session_jsonl" : "unavailable",
            },
            "slack_forward_succeeded",
          );
        } else {
          log.error(
            {
              event: "slack_forward_failed",
              ingressId,
              tenantId,
              slackUserId: slackUserId || null,
              status: proxied.status,
              error: proxied.error,
            },
            "slack_forward_failed",
          );
        }

        await logAuditEvent({
          tenant_id: tenantId,
          action: "slack_webhook_forward",
          resource: "slack",
          outcome: proxied.ok ? "allow" : "error",
          correlation_id: ingressId,
          detail: proxied.ok
            ? `status=${proxied.status}`
            : `status=${proxied.status}; error=${proxied.error?.slice(0, 160) ?? "none"}`,
        });
      } catch (err) {
        log.error(
          { event: "slack_forward_failed", ingressId, tenantId, error: String(err) },
          "slack_forward_failed",
        );
        await logAuditEvent({
          tenant_id: tenantId,
          action: "slack_webhook_forward",
          resource: "slack",
          outcome: "error",
          correlation_id: ingressId,
          detail: String(err).slice(0, 200),
        }).catch(() => {});
      }
    })();

    return c.json({ ok: true });
  });

  // ── WhatsApp (Twilio) ──
  app.post("/webhooks/whatsapp", async (c) => {
    countRequest("whatsapp");
    if (!config.twilioAuthToken) {
      return c.json({ error: "TWILIO_AUTH_TOKEN not configured" }, 503);
    }

    const rawBody = await c.req.text();
    const form = new URLSearchParams(rawBody);
    const twilioSignature = c.req.header("X-Twilio-Signature") ?? "";
    const requestUrl = c.req.url;

    const params: Record<string, string> = {};
    for (const [key, value] of form.entries()) {
      params[key] = value;
    }

    if (!verifyTwilioSignature(config.twilioAuthToken, requestUrl, params, twilioSignature)) {
      return c.text("Invalid Twilio signature", 403);
    }

    // Dedupe
    const messageSid = form.get("MessageSid") ?? "";
    const dedupeKey = messageSid
      ? `dedupe:twilio:${messageSid}`
      : `dedupe:twilio:${rawBody.slice(0, 64)}`;
    if (!(await claimEventDedupe(dedupeKey))) {
      countDedupe();
      return c.text("", 200);
    }

    const from = form.get("From")?.trim() ?? "";
    const body = form.get("Body")?.trim() ?? "";
    const channelUserId = from.replace("whatsapp:", "");

    if (!channelUserId) {
      return c.text("Missing sender", 400);
    }

    const linkCode = extractLinkCode(body);
    if (linkCode) {
      const result = await redeemLinkCode(linkCode, "whatsapp", channelUserId);
      await logAuditEvent({
        tenant_id: result.redeemed ? result.userId : null,
        action: result.redeemed ? "link_code_redeemed" : "link_code_failed",
        resource: "whatsapp",
        outcome: result.redeemed ? "allow" : "deny",
        detail: getLinkAuditDetail(result),
      });
      return c.body(renderTwilioMessage(getLinkRedemptionMessage(result)), {
        status: 200,
        headers: { "Content-Type": "application/xml; charset=utf-8" },
      });
    }

    // Injection check
    if (await checkInjection(body, "whatsapp", null)) {
      return c.text("", 200);
    }

    // Resolve tenant
    const tenant = await resolveTenant("whatsapp", channelUserId, {
      autoApprove: config.allowPublicRegister,
    });
    countTenantRequest(tenant.userId);

    // Access gate
    const access = await checkAccess(tenant, body, "whatsapp");
    if (!access.allowed) {
      return c.text("", 200);
    }

    if (isLinkCommand(body)) {
      const code = await createLinkCode(tenant.userId);
      await logAuditEvent({
        tenant_id: tenant.userId,
        action: "link_code_created",
        resource: "whatsapp",
        outcome: "allow",
        detail: "issued",
      });
      return c.body(renderTwilioMessage(getLinkCodeMessage(code.code)), {
        status: 200,
        headers: { "Content-Type": "application/xml; charset=utf-8" },
      });
    }

    // Quota check
    const budget = await checkBudget(tenant.userId);
    if (!budget.allowed) {
      countQuotaBlock();
      if (await claimQuotaExceededNotice(tenant.userId)) {
        return c.body(renderTwilioMessage(getQuotaExceededMessage(budget)), {
          status: 200,
          headers: { "Content-Type": "application/xml; charset=utf-8" },
        });
      }
      return c.text("", 200);
    }

    if (access.inviteRedeemed) {
      return c.text("", 200);
    }

    // Ack fast, forward in background
    const route = selectRuntimeRoute(tenant, "whatsapp", channelUserId);
    fireAndForget({
      channel: "whatsapp",
      channelUserId,
      text: body,
      tenantId: tenant.userId,
      agentId: route.agentId,
      sessionKey: route.sessionKey,
      isNew: tenant.isNew,
    });

    return c.text("", 200);
  });

  // ── Telegram ──
  app.post("/webhooks/telegram", async (c) => {
    countRequest("telegram");
    if (!config.telegramSecretToken) {
      return c.json({ error: "TELEGRAM_SECRET_TOKEN not configured" }, 503);
    }
    const receivedSecret = c.req.header("X-Telegram-Bot-Api-Secret-Token") ?? "";
    if (!verifyTelegramSecret(config.telegramSecretToken, receivedSecret)) {
      return c.json({ error: "Invalid Telegram secret" }, 401);
    }

    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json({ error: "Invalid JSON payload" }, 400);
    }
    const updateId = body.update_id as number | undefined;

    // Dedupe
    const dedupeKey = `dedupe:telegram:${updateId ?? Date.now()}`;
    if (!(await claimEventDedupe(dedupeKey))) {
      countDedupe();
      return c.json({ ok: true });
    }

    const telegram = extractTelegramContext(body);
    let tenantId: string | null = null;
    let agentId: string | null = null;
    let telegramSessionKey: string | null = null;

    if (telegram.userId) {
      const linkCode = extractLinkCode(telegram.text);
      if (linkCode) {
        if (!isTelegramPrivateChat(body)) {
          const chatId = extractTelegramChatId(body);
          if (chatId) {
            return c.json({
              method: "sendMessage",
              chat_id: chatId,
              text: telegramLinkPrivateOnlyMessage,
            });
          }
          return c.json({ ok: true });
        }
        const result = await redeemLinkCode(linkCode, "telegram", telegram.userId);
        await logAuditEvent({
          tenant_id: result.redeemed ? result.userId : null,
          action: result.redeemed ? "link_code_redeemed" : "link_code_failed",
          resource: "telegram",
          outcome: result.redeemed ? "allow" : "deny",
          detail: getLinkAuditDetail(result),
        });
        const chatId = extractTelegramChatId(body);
        if (chatId) {
          return c.json({
            method: "sendMessage",
            chat_id: chatId,
            text: getLinkRedemptionMessage(result),
          });
        }
        return c.json({ ok: true });
      }

      countTenantRequest(telegram.userId);
      if (telegram.text && (await checkInjection(telegram.text, "telegram", null))) {
        return c.json({ ok: true });
      }

      const tenant = await resolveTenant("telegram", telegram.userId, {
        autoApprove: config.allowPublicRegister,
      });
      tenantId = tenant.userId;
      void touchUser(tenant.userId, telegram.displayName);

      const access = await checkAccess(tenant, telegram.text, "telegram");
      if (!access.allowed) {
        const chatId = extractTelegramChatId(body);
        if (chatId) {
          return c.json({
            method: "sendMessage",
            chat_id: chatId,
            text: access.reason,
          });
        }
        return c.json({ ok: true });
      }

      if (isLinkCommand(telegram.text)) {
        if (!isTelegramPrivateChat(body)) {
          const chatId = extractTelegramChatId(body);
          if (chatId) {
            return c.json({
              method: "sendMessage",
              chat_id: chatId,
              text: telegramLinkPrivateOnlyMessage,
            });
          }
          return c.json({ ok: true });
        }
        const code = await createLinkCode(tenant.userId);
        await logAuditEvent({
          tenant_id: tenant.userId,
          action: "link_code_created",
          resource: "telegram",
          outcome: "allow",
          detail: "issued",
        });
        const chatId = extractTelegramChatId(body);
        if (chatId) {
          return c.json({
            method: "sendMessage",
            chat_id: chatId,
            text: getLinkCodeMessage(code.code),
          });
        }
        return c.json({ ok: true });
      }

      const budget = await checkBudget(tenant.userId);
      if (!budget.allowed) {
        countQuotaBlock();
        if (await claimQuotaExceededNotice(tenant.userId)) {
          const chatId = extractTelegramChatId(body);
          if (chatId) {
            return c.json({
              method: "sendMessage",
              chat_id: chatId,
              text: getQuotaExceededMessage(budget),
            });
          }
        }
        return c.json({ ok: true, quota_exceeded: true });
      }

      const route = selectRuntimeRoute(tenant, "telegram", telegram.userId);
      agentId = route.agentId;
      telegramSessionKey = route.sessionKey;

      if (access.inviteRedeemed) {
        void openclaw.ensurePeerBinding({
          channel: "telegram",
          peerKind: "direct",
          peerId: telegram.userId,
          agentId: route.agentId,
        });
        const chatId = extractTelegramChatId(body);
        if (chatId) {
          return c.json({
            method: "sendMessage",
            chat_id: chatId,
            text: "Your invite code worked — you're all set! Send me a message to get started.",
          });
        }
        return c.json({ ok: true });
      }
    }

    const ingressId = `telegram:${updateId ?? Date.now()}`;
    log.info(
      {
        event: "telegram_ingress_accepted",
        ingressId,
        updateId,
        tenantId,
        telegramUserId: telegram.userId || null,
      },
      "telegram_ingress_accepted",
    );

    // Fast-ack: continue forwarding in background to avoid Telegram timeout-driven retries.
    void (async () => {
      try {
        if (telegram.userId && agentId) {
          log.info(
            {
              event: "telegram_forward_attempt",
              ingressId,
              stage: "ensure_binding",
              updateId,
              tenantId,
              telegramUserId: telegram.userId,
            },
            "telegram_forward_attempt",
          );
          await openclaw.ensurePeerBinding({
            channel: "telegram",
            peerKind: "direct",
            peerId: telegram.userId,
            agentId,
          });
        }

        const captureUsage =
          agentId && telegramSessionKey
            ? await prepareUsageCapture(config.openclawStateDir, agentId, telegramSessionKey)
            : null;

        log.info(
          {
            event: "telegram_forward_attempt",
            ingressId,
            stage: "forward_bridge",
            updateId,
            tenantId,
            telegramUserId: telegram.userId || null,
          },
          "telegram_forward_attempt",
        );

        const proxied = await openclaw.forwardTelegramWebhookUpdate({
          update: body,
          secretToken: receivedSecret || config.telegramSecretToken || undefined,
        });

        if (proxied.ok) {
          const sessionUsage = captureUsage ? await captureUsage() : null;
          if (sessionUsage && tenantId) {
            const name = telegram.displayName || sessionUsage.displayName;
            if (name) void touchUser(tenantId, name);
            if (sessionUsage.totalTokens > 0) {
              const costCents = sessionUsage.costDollars * 100;
              await recordUsage(tenantId, sessionUsage.totalTokens, costCents);
            }
          }
          log.info(
            {
              event: "telegram_forward_succeeded",
              ingressId,
              updateId,
              tenantId,
              telegramUserId: telegram.userId || null,
              status: proxied.status,
              attempts: proxied.attempts,
              tokensUsed: sessionUsage?.totalTokens ?? 0,
              costCents: sessionUsage ? sessionUsage.costDollars * 100 : 0,
              usageSource: sessionUsage ? "session_jsonl" : "unavailable",
            },
            "telegram_forward_succeeded",
          );
          await logAuditEvent({
            tenant_id: tenantId,
            action: "telegram_webhook_forward",
            resource: "telegram",
            outcome: "allow",
            correlation_id: ingressId,
            detail: `status=${proxied.status}; attempts=${proxied.attempts}`,
          });
          return;
        }

        log.error(
          {
            event: "telegram_forward_failed",
            ingressId,
            updateId,
            tenantId,
            telegramUserId: telegram.userId || null,
            status: proxied.status,
            attempts: proxied.attempts,
            reason: proxied.reason,
            error: proxied.error,
          },
          "telegram_forward_failed",
        );
        await logAuditEvent({
          tenant_id: tenantId,
          action: "telegram_webhook_forward",
          resource: "telegram",
          outcome: "error",
          correlation_id: ingressId,
          detail: `status=${proxied.status}; attempts=${proxied.attempts}; reason=${proxied.reason ?? "unknown"}; error=${proxied.error?.slice(0, 160) ?? "none"}`,
        });
      } catch (err) {
        log.error(
          {
            event: "telegram_forward_failed",
            ingressId,
            updateId,
            tenantId,
            telegramUserId: telegram.userId || null,
            error: String(err),
          },
          "telegram_forward_failed",
        );
        await logAuditEvent({
          tenant_id: tenantId,
          action: "telegram_webhook_forward",
          resource: "telegram",
          outcome: "error",
          correlation_id: ingressId,
          detail: String(err).slice(0, 200),
        });
      }
    })();

    return c.json({ ok: true });
  });

  return app;
}
