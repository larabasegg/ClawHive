/**
 * HTTP client for the OpenClaw gateway API.
 *
 * The Router forwards resolved requests to OpenClaw via its gateway HTTP API,
 * setting x-openclaw-agent-id and x-openclaw-session-key headers for per-user routing.
 */

import { randomUUID } from "node:crypto";
import path from "node:path";
import WebSocket, { type RawData } from "ws";
import { getLogger } from "../observability/logger.js";
import {
  buildDeviceAuthPayload,
  publicKeyToBase64Url,
  signPayload,
  type DeviceIdentity,
} from "./device-identity.js";

export interface OpenClawClientOptions {
  gatewayUrl: string;
  gatewayWsUrl: string;
  gatewayToken: string;
  telegramWebhookInternalUrl: string;
  slackWebhookInternalUrl: string;
  deviceIdentity?: DeviceIdentity;
}

export interface ForwardMessageOptions {
  agentId: string;
  sessionKey: string;
  message: string;
  /** Optional user identifier for OpenAI-compatible request attribution. */
  user?: string;
  /** Optional metadata passed through to OpenClaw */
  metadata?: Record<string, unknown>;
}

export interface UsageBreakdown {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  estimated: boolean;
  /** Total cost in US dollars as reported by the provider (0 when unavailable). */
  costDollars: number;
}

export interface ForwardMessageResult {
  ok: boolean;
  response?: string;
  error?: string;
  usage?: UsageBreakdown;
}

export interface EnsurePeerBindingOptions {
  channel: string;
  peerKind: "direct" | "group" | "channel";
  peerId: string;
  agentId: string;
  accountId?: string;
}

function parseTokenCount(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  if (typeof value === "string") {
    const parsed = parseInt(value, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return 0;
}

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

function parseCostTotal(usage: Record<string, unknown> | undefined): number {
  if (!usage) return 0;
  const cost = usage.cost as Record<string, unknown> | undefined;
  if (!cost) return 0;
  const total = cost.total;
  return typeof total === "number" && Number.isFinite(total) && total >= 0 ? total : 0;
}

export function deriveUsageBreakdown(
  payload: { usage?: Record<string, unknown> },
  promptText: string,
  completionText: string,
): UsageBreakdown {
  const u = payload.usage;

  // Support both OpenAI-compatible (prompt_tokens) and OpenClaw (input) field names
  const promptTokens = parseTokenCount(u?.prompt_tokens) || parseTokenCount(u?.input);
  const completionTokens = parseTokenCount(u?.completion_tokens) || parseTokenCount(u?.output);
  const totalTokens = parseTokenCount(u?.total_tokens) || parseTokenCount(u?.totalTokens);
  const cacheReadTokens = parseTokenCount(u?.cacheRead) || parseTokenCount(u?.cache_read_tokens);
  const cacheWriteTokens = parseTokenCount(u?.cacheWrite) || parseTokenCount(u?.cache_write_tokens);
  const costDollars = parseCostTotal(u);

  if (totalTokens > 0) {
    return {
      promptTokens,
      completionTokens,
      totalTokens,
      cacheReadTokens,
      cacheWriteTokens,
      estimated: false,
      costDollars,
    };
  }

  const estimatedPrompt = estimateTokens(promptText);
  const estimatedCompletion = estimateTokens(completionText);
  return {
    promptTokens: estimatedPrompt,
    completionTokens: estimatedCompletion,
    totalTokens: estimatedPrompt + estimatedCompletion,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    estimated: true,
    costDollars: 0,
  };
}

function normalizeConfiguredPath(value: string): string {
  return value.trim().replace(/[\\/]+$/, "");
}

function resolveStateDirForAgentWorkspaces(config: Record<string, unknown>): string {
  const agents = config.agents as Record<string, unknown> | undefined;
  const defaults = agents?.defaults as Record<string, unknown> | undefined;

  const defaultWorkspace =
    typeof defaults?.workspace === "string" ? normalizeConfiguredPath(defaults.workspace) : "";
  if (defaultWorkspace) {
    const workspaceBase = path.basename(defaultWorkspace);
    if (workspaceBase === "workspace" || workspaceBase.startsWith("workspace-")) {
      return path.dirname(defaultWorkspace);
    }
    return defaultWorkspace;
  }

  const sandbox = defaults?.sandbox as Record<string, unknown> | undefined;
  const workspaceRoot =
    typeof sandbox?.workspaceRoot === "string"
      ? normalizeConfiguredPath(sandbox.workspaceRoot)
      : "";
  if (workspaceRoot) {
    const rootBase = path.basename(workspaceRoot);
    if (rootBase === "sandboxes" || rootBase.startsWith("sandboxes-")) {
      return path.dirname(workspaceRoot);
    }
    return workspaceRoot;
  }

  return "/root/.openclaw";
}

export function ensureAgentWorkspaceEntry(
  config: Record<string, unknown>,
  agentId: string,
  displayName?: string,
): boolean {
  const normalizedAgentId = agentId.trim().toLowerCase();
  if (!normalizedAgentId) return false;

  const root = resolveStateDirForAgentWorkspaces(config);

  const currentAgents = config.agents as Record<string, unknown> | undefined;
  const agents = currentAgents && typeof currentAgents === "object" ? currentAgents : {};
  config.agents = agents;

  const listRaw = agents.list;
  const list = Array.isArray(listRaw) ? [...listRaw] : [];

  const exists = list.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const id = (entry as Record<string, unknown>).id;
    return typeof id === "string" && id.trim().toLowerCase() === normalizedAgentId;
  });
  if (exists) return false;

  list.push({
    id: normalizedAgentId,
    name: (displayName || normalizedAgentId).trim(),
    workspace: `${root}/workspace-${normalizedAgentId}`,
  });
  agents.list = list;
  return true;
}

export function resolveAgentWorkspacePath(
  config: Record<string, unknown>,
  agentId: string,
): string {
  const normalizedAgentId = agentId.trim().toLowerCase();
  if (!normalizedAgentId) {
    return "";
  }

  const agents = config.agents as Record<string, unknown> | undefined;
  const listRaw = agents?.list;
  const list = Array.isArray(listRaw) ? listRaw : [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim().toLowerCase() : "";
    if (id !== normalizedAgentId) continue;
    const configuredWorkspace =
      typeof record.workspace === "string" ? normalizeConfiguredPath(record.workspace) : "";
    if (configuredWorkspace) {
      return configuredWorkspace;
    }
    break;
  }

  const root = resolveStateDirForAgentWorkspaces(config);
  return `${root}/workspace-${normalizedAgentId}`;
}

export class OpenClawClient {
  private baseUrl: string;
  private wsUrl: string;
  private token: string;
  private telegramWebhookInternalUrl: string;
  private slackWebhookInternalUrl: string;
  private deviceIdentity: DeviceIdentity | null;
  private ensuredBindings = new Map<string, string>();
  private ensuredAgentWorkspaces = new Set<string>();
  private agentWorkspaceEnsureInFlight = new Map<string, Promise<void>>();
  private bindingEnsureInFlight = new Map<string, Promise<{ wrote: boolean }>>();
  private bindingWriteCooldownUntil = new Map<string, number>();
  private readonly bindingWriteDebounceMs = 2_000;
  private readonly telegramForwardMaxAttempts = 5;
  private readonly telegramForwardAttemptTimeoutMs = 12_000;

  constructor(opts: OpenClawClientOptions) {
    this.baseUrl = opts.gatewayUrl.replace(/\/$/, "");
    this.wsUrl = opts.gatewayWsUrl.replace(/\/$/, "");
    this.token = opts.gatewayToken;
    this.telegramWebhookInternalUrl = opts.telegramWebhookInternalUrl.replace(/\/$/, "");
    this.slackWebhookInternalUrl = opts.slackWebhookInternalUrl.replace(/\/$/, "");
    this.deviceIdentity = opts.deviceIdentity ?? null;
  }

  /**
   * Forward a message to a specific OpenClaw agent.
   */
  async forwardMessage(opts: ForwardMessageOptions): Promise<ForwardMessageResult> {
    const log = getLogger();
    // OpenClaw gateway exposes OpenAI-compatible HTTP at /v1/chat/completions.
    const url = `${this.baseUrl}/v1/chat/completions`;

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          "x-openclaw-agent-id": opts.agentId,
          "x-openclaw-session-key": opts.sessionKey,
        },
        body: JSON.stringify({
          model: "openclaw",
          stream: false,
          messages: [{ role: "user", content: opts.message }],
          ...(opts.user ? { user: opts.user } : {}),
        }),
      });

      if (!res.ok) {
        const body = await res.text();
        log.error({ status: res.status, body, agentId: opts.agentId }, "OpenClaw forward failed");
        return { ok: false, error: `HTTP ${res.status}: ${body}` };
      }

      const data = (await res.json()) as {
        usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; total_tokens?: unknown };
        choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content === "string") {
        return {
          ok: true,
          response: content,
          usage: deriveUsageBreakdown(data, opts.message, content),
        };
      }
      if (Array.isArray(content)) {
        const text = content
          .map((part) => (typeof part?.text === "string" ? part.text : ""))
          .filter(Boolean)
          .join("\n");
        return {
          ok: true,
          response: text,
          usage: deriveUsageBreakdown(data, opts.message, text),
        };
      }
      return {
        ok: true,
        usage: deriveUsageBreakdown(data, opts.message, ""),
      };
    } catch (err) {
      log.error({ err, agentId: opts.agentId }, "OpenClaw forward error");
      return { ok: false, error: String(err) };
    }
  }

  async forwardTelegramWebhookUpdate(opts: {
    update: unknown;
    secretToken?: string;
  }): Promise<{ ok: boolean; status: number; attempts: number; reason?: string; error?: string }> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if (opts.secretToken) {
      headers["X-Telegram-Bot-Api-Secret-Token"] = opts.secretToken;
    }

    let lastStatus = 0;
    let lastReason = "unknown";
    let lastError = "unknown error";

    for (let attempt = 1; attempt <= this.telegramForwardMaxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.telegramForwardAttemptTimeoutMs);

      try {
        const res = await fetch(this.telegramWebhookInternalUrl, {
          method: "POST",
          headers,
          body: JSON.stringify(opts.update),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        if (res.ok) {
          return {
            ok: true,
            status: res.status,
            attempts: attempt,
            reason: "ok",
          };
        }

        const body = await res.text();
        const errorText = body.slice(0, 500) || `HTTP ${res.status}`;
        const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
        lastStatus = res.status;
        lastReason = retryable ? "retryable_http_error" : "non_retryable_http_error";
        lastError = errorText;

        if (!retryable || attempt === this.telegramForwardMaxAttempts) {
          return {
            ok: false,
            status: lastStatus,
            attempts: attempt,
            reason: lastReason,
            error: lastError,
          };
        }
      } catch (err) {
        clearTimeout(timeout);
        const isTimeout = err instanceof Error && err.name === "AbortError";
        lastStatus = 0;

        if (isTimeout) {
          // OpenClaw's webhook handler is synchronous: it blocks until the
          // agent run finishes. A timeout means OpenClaw received the update
          // but processing is slow (tool use, long LLM calls). The message
          // IS being handled — treat this as accepted, not failed.
          return {
            ok: true,
            status: 202,
            attempts: attempt,
            reason: "accepted_timeout",
          };
        }

        const errStr = String(err);
        const isConnRefused = errStr.includes("ECONNREFUSED");
        lastReason = isConnRefused ? "gateway_restarting" : "transport_error";
        lastError = errStr;

        if (attempt === this.telegramForwardMaxAttempts) {
          return {
            ok: false,
            status: lastStatus,
            attempts: attempt,
            reason: lastReason,
            error: lastError,
          };
        }
      }

      const backoffMs = this.getTelegramForwardBackoffMs(attempt);
      await this.sleep(backoffMs);
    }

    return {
      ok: false,
      status: lastStatus,
      attempts: this.telegramForwardMaxAttempts,
      reason: lastReason,
      error: lastError,
    };
  }

  async forwardSlackWebhookEvent(opts: {
    rawBody: string;
    headers: Record<string, string>;
  }): Promise<{ ok: boolean; status: number; body?: string; error?: string }> {
    const maxAttempts = 4;
    const retryDelayMs = 3_000;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const res = await fetch(this.slackWebhookInternalUrl, {
          method: "POST",
          headers: opts.headers,
          body: opts.rawBody,
        });
        const body = await res.text();
        return { ok: res.ok, status: res.status, body };
      } catch (err) {
        const msg = String(err);
        const isTransient =
          msg.includes("fetch failed") ||
          msg.includes("ECONNREFUSED") ||
          msg.includes("ECONNRESET");
        if (!isTransient || attempt === maxAttempts) {
          return { ok: false, status: 0, error: msg };
        }
        getLogger().info(
          { event: "slack_forward_retry", attempt, maxAttempts, error: msg },
          `Slack forward failed (transient), retrying in ${retryDelayMs}ms`,
        );
        await this.sleep(retryDelayMs);
      }
    }
    return { ok: false, status: 0, error: "exhausted retries" };
  }

  isBindingCached(channel: string, peerKind: string, peerId: string, accountId?: string): boolean {
    const cacheKey = `${channel.trim().toLowerCase()}|${(accountId ?? "").trim() || "default"}|${peerKind.trim().toLowerCase()}|${peerId.trim()}`;
    return this.ensuredBindings.has(cacheKey);
  }

  async ensurePeerBinding(opts: EnsurePeerBindingOptions): Promise<{ newBinding: boolean }> {
    const channel = opts.channel.trim().toLowerCase();
    const peerKind = opts.peerKind.trim().toLowerCase();
    const bindingPeerKind = peerKind;
    const peerId = opts.peerId.trim();
    const agentId = opts.agentId.trim().toLowerCase();
    const accountId = (opts.accountId ?? "").trim();
    if (!channel || !peerKind || !peerId || !agentId) {
      return { newBinding: false };
    }

    const cacheKey = `${channel}|${accountId || "default"}|${peerKind}|${peerId}`;
    if (this.ensuredBindings.get(cacheKey) === agentId) {
      return { newBinding: false };
    }

    const inFlight = this.bindingEnsureInFlight.get(cacheKey);
    if (inFlight) {
      await inFlight;
      if (this.ensuredBindings.get(cacheKey) === agentId) {
        return { newBinding: false };
      }
    }

    const ensureTask = this.ensurePeerBindingWithRetry({
      cacheKey,
      channel,
      peerKind,
      bindingPeerKind,
      peerId,
      agentId,
      accountId,
    });
    this.bindingEnsureInFlight.set(cacheKey, ensureTask);
    try {
      const result = await ensureTask;
      return { newBinding: result.wrote };
    } finally {
      if (this.bindingEnsureInFlight.get(cacheKey) === ensureTask) {
        this.bindingEnsureInFlight.delete(cacheKey);
      }
    }
  }

  private async ensurePeerBindingWithRetry(opts: {
    cacheKey: string;
    channel: string;
    peerKind: string;
    bindingPeerKind: string;
    peerId: string;
    agentId: string;
    accountId: string;
  }): Promise<{ wrote: boolean }> {
    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const snapshot = await this.readConfigSnapshot();
      const configObj = snapshot.config as Record<string, unknown>;
      const workspacePath = resolveAgentWorkspacePath(configObj, opts.agentId);
      await this.ensureAgentWorkspaceProvisioned(opts.agentId, workspacePath);
      const bindingsRaw = configObj.bindings;
      const bindings = Array.isArray(bindingsRaw) ? [...bindingsRaw] : [];

      let changed = false;
      let matched = false;

      for (let i = 0; i < bindings.length; i += 1) {
        const entry = bindings[i];
        if (!entry || typeof entry !== "object") {
          continue;
        }
        const record = entry as Record<string, unknown>;
        const match = record.match as Record<string, unknown> | undefined;
        if (!match || typeof match !== "object") {
          continue;
        }

        const matchChannel =
          typeof match.channel === "string" ? match.channel.trim().toLowerCase() : "";
        if (matchChannel !== opts.channel) {
          continue;
        }

        const matchAccount = typeof match.accountId === "string" ? match.accountId.trim() : "";
        if ((opts.accountId || "") !== matchAccount) {
          continue;
        }

        const peer = match.peer as Record<string, unknown> | undefined;
        const matchPeerKind = typeof peer?.kind === "string" ? peer.kind.trim().toLowerCase() : "";
        const matchPeerId = typeof peer?.id === "string" ? peer.id.trim() : "";
        const peerKindMatches =
          opts.peerKind === "direct"
            ? matchPeerKind === "direct" || matchPeerKind === "dm"
            : matchPeerKind === opts.bindingPeerKind;
        if (!peerKindMatches || matchPeerId !== opts.peerId) {
          continue;
        }

        matched = true;
        const currentAgent =
          typeof record.agentId === "string" ? record.agentId.trim().toLowerCase() : "";
        if (currentAgent !== opts.agentId) {
          bindings[i] = {
            ...record,
            agentId: opts.agentId,
          };
          changed = true;
        }
      }

      if (!matched) {
        const match: Record<string, unknown> = {
          channel: opts.channel,
          peer: { kind: opts.bindingPeerKind, id: opts.peerId },
        };
        if (opts.accountId) {
          match.accountId = opts.accountId;
        }
        const newBindingEntry = { agentId: opts.agentId, match };
        bindings.push(newBindingEntry);
        changed = true;
      }

      if (!changed) {
        this.ensuredBindings.set(opts.cacheKey, opts.agentId);
        return { wrote: false };
      }

      await this.waitForBindingWriteWindow(opts.cacheKey);
      configObj.bindings = bindings;

      try {
        await this.writeConfigSnapshot(snapshot.hash, configObj);
        this.ensuredBindings.set(opts.cacheKey, opts.agentId);
        this.bindingWriteCooldownUntil.set(opts.cacheKey, Date.now() + this.bindingWriteDebounceMs);
        return { wrote: true };
      } catch (err) {
        const message = String(err);
        const isConfigChanged = message.includes("config changed since last load");
        const rateLimitMatch = message.match(/retry after (\d+)s/);
        if (rateLimitMatch) {
          const waitSec = parseInt(rateLimitMatch[1], 10);
          getLogger().info(
            { event: "config_patch_rate_limited", waitSec, attempt },
            `config.patch rate-limited, waiting ${waitSec}s before retry`,
          );
          await this.sleep((waitSec + 1) * 1000);
          continue;
        }
        if (!isConfigChanged || attempt === maxAttempts) {
          throw err;
        }
      }
    }
    return { wrote: false };
  }

  private async ensureAgentWorkspaceProvisioned(
    agentId: string,
    workspacePath: string,
  ): Promise<void> {
    if (!agentId || !workspacePath) return;
    if (this.ensuredAgentWorkspaces.has(agentId)) return;

    const inFlight = this.agentWorkspaceEnsureInFlight.get(agentId);
    if (inFlight) {
      await inFlight;
      return;
    }

    const ensureTask = (async () => {
      const log = getLogger();
      try {
        log.info(
          { event: "agent_provision_update", agentId, workspacePath },
          "agents.update attempt",
        );
        await this.rpcRequest("agents.update", {
          agentId,
          workspace: workspacePath,
        });
        log.info({ event: "agent_provision_update_ok", agentId }, "agents.update succeeded");
      } catch (err) {
        const message = String(err);
        const isMissingAgent = message.includes("not found");
        log.info(
          { event: "agent_provision_update_fail", agentId, isMissingAgent, errorMsg: message },
          "agents.update failed",
        );
        if (!isMissingAgent) {
          throw err;
        }

        try {
          log.info(
            { event: "agent_provision_create", agentId, workspacePath },
            "agents.create attempt",
          );
          await this.rpcRequest("agents.create", {
            name: agentId,
            workspace: workspacePath,
          });
          log.info({ event: "agent_provision_create_ok", agentId }, "agents.create succeeded");
        } catch (createErr) {
          const createMessage = String(createErr);
          const alreadyExists = createMessage.includes("already exists");
          log.info(
            {
              event: "agent_provision_create_fail",
              agentId,
              alreadyExists,
              errorMsg: createMessage,
            },
            "agents.create failed",
          );
          if (!alreadyExists) {
            throw createErr;
          }
          await this.rpcRequest("agents.update", {
            agentId,
            workspace: workspacePath,
          });
        }
      }

      this.ensuredAgentWorkspaces.add(agentId);
      log.info({ event: "agent_provision_done", agentId }, "agent provisioning complete");
    })();

    this.agentWorkspaceEnsureInFlight.set(agentId, ensureTask);
    try {
      await ensureTask;
    } finally {
      if (this.agentWorkspaceEnsureInFlight.get(agentId) === ensureTask) {
        this.agentWorkspaceEnsureInFlight.delete(agentId);
      }
    }
  }

  private async waitForBindingWriteWindow(cacheKey: string): Promise<void> {
    const until = this.bindingWriteCooldownUntil.get(cacheKey) ?? 0;
    const waitMs = until - Date.now();
    if (waitMs > 0) {
      await this.sleep(waitMs);
    }
  }

  private getTelegramForwardBackoffMs(attempt: number): number {
    return Math.min(1_000 * Math.pow(2, attempt - 1), 8_000);
  }

  private async sleep(ms: number): Promise<void> {
    if (ms <= 0) return;
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Check OpenClaw gateway health.
   */
  async healthCheck(): Promise<boolean> {
    try {
      // OpenClaw does not expose a dedicated HTTP /health endpoint.
      // Any HTTP response means the gateway is reachable.
      const res = await fetch(`${this.baseUrl}/`, {
        headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
      });
      return res.status > 0;
    } catch {
      return false;
    }
  }

  private async readConfigSnapshot(): Promise<{ hash: string; config: unknown }> {
    const payload = await this.rpcRequest<{
      hash?: string;
      raw?: string;
      config?: unknown;
    }>("config.get", {});

    if (!payload || typeof payload.hash !== "string" || !payload.hash.trim()) {
      throw new Error("OpenClaw config.get did not return a valid hash");
    }

    if (typeof payload.raw === "string" && payload.raw.trim()) {
      return {
        hash: payload.hash,
        config: JSON.parse(payload.raw),
      };
    }

    if (payload.config && typeof payload.config === "object") {
      return {
        hash: payload.hash,
        config: payload.config,
      };
    }

    throw new Error("OpenClaw config.get did not return config content");
  }

  private async writeConfigSnapshot(baseHash: string, config: unknown): Promise<void> {
    await this.rpcRequest("config.patch", {
      baseHash,
      raw: JSON.stringify(config),
    });
  }

  private static readonly CONNECT_CLIENT_ID = "openclaw-control-ui";
  private static readonly CONNECT_CLIENT_MODE = "ui";
  private static readonly CONNECT_ROLE = "operator";
  private static readonly CONNECT_SCOPES = ["operator.admin", "operator.read", "operator.write"];

  private buildDeviceField(nonce?: string): Record<string, unknown> | undefined {
    if (!this.deviceIdentity) return undefined;
    const signedAtMs = Date.now();
    const payload = buildDeviceAuthPayload({
      deviceId: this.deviceIdentity.deviceId,
      clientId: OpenClawClient.CONNECT_CLIENT_ID,
      clientMode: OpenClawClient.CONNECT_CLIENT_MODE,
      role: OpenClawClient.CONNECT_ROLE,
      scopes: OpenClawClient.CONNECT_SCOPES,
      signedAtMs,
      token: this.token || null,
      nonce: nonce ?? null,
    });
    return {
      id: this.deviceIdentity.deviceId,
      publicKey: publicKeyToBase64Url(this.deviceIdentity.publicKeyPem),
      signature: signPayload(this.deviceIdentity.privateKeyPem, payload),
      signedAt: signedAtMs,
      ...(nonce ? { nonce } : {}),
    };
  }

  private async rpcRequest<T>(method: string, params: unknown): Promise<T> {
    const connectReqId = randomUUID();
    const reqId = randomUUID();
    const timeoutMs = 15_000;

    return await new Promise<T>((resolve, reject) => {
      let connectSent = false;
      let done = false;
      const ws = new WebSocket(this.wsUrl, { headers: { Origin: "http://router:3000" } });

      const timeout = setTimeout(() => {
        fail(new Error(`OpenClaw RPC timeout for method "${method}"`));
      }, timeoutMs);

      const cleanup = () => {
        clearTimeout(timeout);
        ws.removeAllListeners("open");
        ws.removeAllListeners("message");
        ws.removeAllListeners("error");
        ws.removeAllListeners("close");
      };

      const finish = (value: T) => {
        if (done) return;
        done = true;
        cleanup();
        try {
          ws.close();
        } catch {
          // Ignore close failures.
        }
        resolve(value);
      };

      const fail = (err: Error) => {
        if (done) return;
        done = true;
        cleanup();
        try {
          ws.close();
        } catch {
          // Ignore close failures.
        }
        reject(err);
      };

      const send = (frame: Record<string, unknown>) => {
        try {
          ws.send(JSON.stringify(frame));
        } catch (err) {
          fail(new Error(`Failed to send OpenClaw RPC frame: ${String(err)}`));
        }
      };

      const sendConnect = (nonce?: string) => {
        if (connectSent || ws.readyState !== WebSocket.OPEN) {
          return;
        }
        connectSent = true;
        send({
          type: "req",
          id: connectReqId,
          method: "connect",
          params: {
            minProtocol: 3,
            maxProtocol: 3,
            client: {
              id: OpenClawClient.CONNECT_CLIENT_ID,
              displayName: "ClawHive Router",
              version: "0.1.0",
              platform: "node",
              mode: OpenClawClient.CONNECT_CLIENT_MODE,
            },
            caps: [],
            role: OpenClawClient.CONNECT_ROLE,
            scopes: OpenClawClient.CONNECT_SCOPES,
            auth: this.token
              ? {
                  token: this.token,
                  password: this.token,
                }
              : undefined,
            device: this.buildDeviceField(nonce),
          },
        });
      };

      ws.on("open", () => {
        if (!this.deviceIdentity) {
          sendConnect();
        }
      });

      ws.on("message", (rawData: RawData) => {
        let frame: Record<string, unknown>;
        try {
          frame = JSON.parse(rawData.toString()) as Record<string, unknown>;
        } catch {
          return;
        }

        const frameType = typeof frame.type === "string" ? frame.type : "";
        const isEvent = frameType === "evt" || frameType === "event";
        if (isEvent && frame.event === "connect.challenge") {
          const payload = frame.payload as { nonce?: unknown } | undefined;
          const nonce = typeof payload?.nonce === "string" ? payload.nonce : undefined;
          sendConnect(nonce);
          return;
        }

        if (frameType !== "res") {
          return;
        }

        const responseId = typeof frame.id === "string" ? frame.id : "";
        const ok = frame.ok === true;
        const errorMessage =
          typeof (frame.error as { message?: unknown } | undefined)?.message === "string"
            ? ((frame.error as { message?: string }).message ?? "unknown error")
            : "unknown error";

        if (responseId === connectReqId) {
          if (!ok) {
            fail(new Error(`OpenClaw connect failed: ${errorMessage}`));
            return;
          }
          send({
            type: "req",
            id: reqId,
            method,
            params,
          });
          return;
        }

        if (responseId !== reqId) {
          return;
        }

        if (!ok) {
          fail(new Error(`OpenClaw ${method} failed: ${errorMessage}`));
          return;
        }

        finish((frame.payload as T) ?? ({} as T));
      });

      ws.on("error", (err: Error) => {
        fail(new Error(`OpenClaw WS error: ${String(err)}`));
      });

      ws.on("close", (code: number, reason: Buffer) => {
        if (done) return;
        const reasonText = reason.toString();
        fail(new Error(`OpenClaw WS closed (${code}): ${reasonText}`));
      });
    });
  }
}
