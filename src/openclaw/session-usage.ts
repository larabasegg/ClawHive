/**
 * Reads real token usage and cost from OpenClaw session JSONL files.
 *
 * After the Router forwards a webhook to OpenClaw, the agent run appends
 * assistant messages (with provider-reported usage and cost) to a per-session
 * JSONL file.  This module reads new entries since a given byte offset to
 * capture exactly the usage incurred by the latest turn.
 *
 * Layout on disk:
 *   {stateDir}/agents/{agentId}/sessions/sessions.json   — session-key → metadata
 *   {stateDir}/agents/{agentId}/sessions/{sessionId}.jsonl — append-only message log
 */

import { open, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { getLogger } from "../observability/logger.js";

export interface SessionUsage {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  /** Total cost in US dollars across all assistant messages in the range. */
  costDollars: number;
  /** Number of assistant messages that contributed to the totals. */
  messageCount: number;
  /** User display name from OpenClaw session metadata (may be null). */
  displayName: string | null;
}

export interface ResolvedSession {
  sessionFile: string;
  /** Display name from OpenClaw's origin.label (e.g. "User Name"). */
  displayName: string | null;
}

// sessionKey → resolved session info
const sessionFileCache = new Map<string, { resolved: ResolvedSession; resolvedAt: number }>();
const CACHE_TTL_MS = 60_000;

/**
 * Resolve the JSONL file path for a given agent + session key.
 *
 * Reads the agent's `sessions.json` and caches the result.
 * Also extracts the user's display name from `origin.label`.
 */
export async function resolveSessionFile(
  stateDir: string,
  agentId: string,
  sessionKey: string,
): Promise<ResolvedSession | null> {
  const cached = sessionFileCache.get(sessionKey);
  if (cached && Date.now() - cached.resolvedAt < CACHE_TTL_MS) {
    return cached.resolved;
  }

  const sessionsJsonPath = path.join(stateDir, "agents", agentId, "sessions", "sessions.json");
  try {
    const raw = await readFile(sessionsJsonPath, "utf-8");
    const sessions = JSON.parse(raw) as Record<
      string,
      {
        sessionFile?: string;
        sessionId?: string;
        origin?: { label?: string };
      }
    >;

    // OpenClaw lowercases session keys; the Router may use original casing
    const entry =
      sessions[sessionKey] ??
      sessions[sessionKey.toLowerCase()] ??
      Object.values(sessions).find(
        (_v, i) => Object.keys(sessions)[i].toLowerCase() === sessionKey.toLowerCase(),
      );
    if (!entry) return null;

    let sessionFile = entry.sessionFile;
    if (!sessionFile && entry.sessionId) {
      sessionFile = path.join(stateDir, "agents", agentId, "sessions", `${entry.sessionId}.jsonl`);
    }
    if (!sessionFile) return null;

    const displayName =
      typeof entry.origin?.label === "string" && entry.origin.label.trim()
        ? entry.origin.label.trim()
        : null;

    const resolved: ResolvedSession = { sessionFile, displayName };
    sessionFileCache.set(sessionKey, { resolved, resolvedAt: Date.now() });
    return resolved;
  } catch {
    return null;
  }
}

/**
 * Return the current byte size of a session JSONL file (used as a checkpoint
 * before forwarding so we can read only new data afterwards).
 */
export async function getSessionFileOffset(filePath: string): Promise<number> {
  try {
    const s = await stat(filePath);
    return s.size;
  } catch {
    return 0;
  }
}

/**
 * Read new assistant-message usage from a JSONL file starting at `fromOffset`.
 *
 * Only parses bytes written after `fromOffset`, so the cost is proportional
 * to the data produced by a single agent turn — not the entire session history.
 */
export async function readUsageSince(
  filePath: string,
  fromOffset: number,
): Promise<SessionUsage | null> {
  const log = getLogger();

  let fileSize: number;
  try {
    const s = await stat(filePath);
    fileSize = s.size;
  } catch {
    return null;
  }

  if (fileSize <= fromOffset) return null;

  const bytesToRead = fileSize - fromOffset;

  // Safety: don't read more than 512 KB in one go (protects against
  // extremely long agent runs with many tool-call turns).
  const MAX_READ = 512 * 1024;
  const readStart = bytesToRead > MAX_READ ? fileSize - MAX_READ : fromOffset;

  let chunk: string;
  try {
    const fd = await open(filePath, "r");
    try {
      const buf = Buffer.alloc(fileSize - readStart);
      await fd.read(buf, 0, buf.length, readStart);
      chunk = buf.toString("utf-8");
    } finally {
      await fd.close();
    }
  } catch (err) {
    log.warn({ err, filePath }, "session-usage: failed to read JSONL");
    return null;
  }

  let totalTokens = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let costDollars = 0;
  let messageCount = 0;

  const lines = chunk.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    try {
      const entry = JSON.parse(trimmed) as {
        type?: string;
        message?: {
          role?: string;
          usage?: Record<string, unknown>;
        };
      };

      if (entry.type !== "message") continue;
      if (entry.message?.role !== "assistant") continue;

      const u = entry.message.usage;
      if (!u) continue;

      const t = safeNum(u.totalTokens) || safeNum(u.total_tokens);
      if (t <= 0) continue;

      totalTokens += t;
      inputTokens += safeNum(u.input) || safeNum(u.prompt_tokens);
      outputTokens += safeNum(u.output) || safeNum(u.completion_tokens);
      cacheReadTokens += safeNum(u.cacheRead) || safeNum(u.cache_read_tokens);

      const cost = u.cost as Record<string, unknown> | undefined;
      if (cost) {
        costDollars += safeNum(cost.total);
      }

      messageCount += 1;
    } catch {
      // Skip malformed lines
    }
  }

  if (messageCount === 0) return null;

  return {
    totalTokens,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    costDollars,
    messageCount,
    displayName: null,
  };
}

/**
 * Convenience: resolve the session file, snapshot offset, and return a
 * function that reads usage after the forward completes.
 *
 * Usage:
 *   const capture = await prepareUsageCapture(stateDir, agentId, sessionKey);
 *   await forwardWebhook(...);
 *   const usage = await capture();
 */
export async function prepareUsageCapture(
  stateDir: string,
  agentId: string,
  sessionKey: string,
): Promise<(() => Promise<SessionUsage | null>) | null> {
  if (!stateDir) return null;

  const resolved = await resolveSessionFile(stateDir, agentId, sessionKey);
  if (!resolved) return null;

  const offset = await getSessionFileOffset(resolved.sessionFile);

  return async () => {
    // Poll for new data: on networked filesystems (EFS/NFS) the kernel may
    // cache file metadata for several seconds, so a single read right after
    // the forward returns can miss data that was just written by OpenClaw.
    // On local filesystems the first attempt succeeds immediately.
    const MAX_WAIT_MS = 15_000;
    const POLL_MS = 2_000;
    const deadline = Date.now() + MAX_WAIT_MS;

    let usage: SessionUsage | null = null;
    while (Date.now() < deadline) {
      usage = await readUsageSince(resolved.sessionFile, offset);
      if (usage && usage.totalTokens > 0) break;
      await new Promise((r) => setTimeout(r, POLL_MS));
    }

    if (usage && usage.totalTokens > 0) {
      usage.displayName = resolved.displayName;
      return usage;
    }

    if (resolved.displayName) {
      return {
        totalTokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        costDollars: 0,
        messageCount: 0,
        displayName: resolved.displayName,
      };
    }
    return null;
  };
}

function safeNum(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  return 0;
}
