import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile, rm, appendFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  resolveSessionFile,
  getSessionFileOffset,
  readUsageSince,
  prepareUsageCapture,
} from "../src/openclaw/session-usage.js";

let tmpDir: string;
let stateDir: string;

function makeAssistantLine(overrides: {
  input?: number;
  output?: number;
  totalTokens?: number;
  cacheRead?: number;
  costTotal?: number;
  id?: string;
}): string {
  const entry = {
    type: "message",
    id: overrides.id ?? "msg-1",
    timestamp: new Date().toISOString(),
    message: {
      role: "assistant",
      content: [{ type: "text", text: "Hello" }],
      usage: {
        input: overrides.input ?? 100,
        output: overrides.output ?? 50,
        cacheRead: overrides.cacheRead ?? 0,
        cacheWrite: 0,
        totalTokens: overrides.totalTokens ?? 150,
        cost: {
          input: 0.001,
          output: 0.002,
          cacheRead: 0,
          cacheWrite: 0,
          total: overrides.costTotal ?? 0.003,
        },
      },
    },
  };
  return JSON.stringify(entry);
}

function makeUserLine(text: string, id?: string): string {
  return JSON.stringify({
    type: "message",
    id: id ?? "user-1",
    timestamp: new Date().toISOString(),
    message: { role: "user", content: [{ type: "text", text }] },
  });
}

function makeSessionHeader(sessionId: string): string {
  return JSON.stringify({
    type: "session",
    version: 3,
    id: sessionId,
    timestamp: new Date().toISOString(),
  });
}

beforeEach(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "session-usage-test-"));
  stateDir = tmpDir;
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("resolveSessionFile", () => {
  it("resolves session file path from sessions.json", async () => {
    const agentDir = path.join(stateDir, "agents", "agent-1", "sessions");
    await mkdir(agentDir, { recursive: true });

    const sessionId = "abc-123";
    const sessionsJson = {
      "agent:agent-1:slack:direct:user1": {
        sessionId,
        sessionFile: path.join(agentDir, `${sessionId}.jsonl`),
        origin: { label: "Test User" },
      },
    };
    await writeFile(path.join(agentDir, "sessions.json"), JSON.stringify(sessionsJson));

    const result = await resolveSessionFile(
      stateDir,
      "agent-1",
      "agent:agent-1:slack:direct:user1",
    );
    expect(result).not.toBeNull();
    expect(result!.sessionFile).toBe(path.join(agentDir, `${sessionId}.jsonl`));
    expect(result!.displayName).toBe("Test User");
  });

  it("computes path from sessionId when sessionFile is missing", async () => {
    const agentDir = path.join(stateDir, "agents", "agent-2", "sessions");
    await mkdir(agentDir, { recursive: true });

    const sessionsJson = {
      "agent:agent-2:telegram:direct:user2": {
        sessionId: "def-456",
      },
    };
    await writeFile(path.join(agentDir, "sessions.json"), JSON.stringify(sessionsJson));

    const result = await resolveSessionFile(
      stateDir,
      "agent-2",
      "agent:agent-2:telegram:direct:user2",
    );
    expect(result).not.toBeNull();
    expect(result!.sessionFile).toBe(path.join(agentDir, "def-456.jsonl"));
    expect(result!.displayName).toBeNull();
  });

  it("returns null when session key is not found", async () => {
    const agentDir = path.join(stateDir, "agents", "agent-3", "sessions");
    await mkdir(agentDir, { recursive: true });
    await writeFile(path.join(agentDir, "sessions.json"), "{}");

    const result = await resolveSessionFile(stateDir, "agent-3", "no-such-key");
    expect(result).toBeNull();
  });

  it("returns null when sessions.json does not exist", async () => {
    const result = await resolveSessionFile(stateDir, "nonexistent", "key");
    expect(result).toBeNull();
  });
});

describe("getSessionFileOffset", () => {
  it("returns file size for existing file", async () => {
    const filePath = path.join(tmpDir, "test.jsonl");
    const content = makeAssistantLine({}) + "\n";
    await writeFile(filePath, content);

    const offset = await getSessionFileOffset(filePath);
    expect(offset).toBe(Buffer.byteLength(content));
  });

  it("returns 0 for non-existent file", async () => {
    const offset = await getSessionFileOffset(path.join(tmpDir, "nope.jsonl"));
    expect(offset).toBe(0);
  });
});

describe("readUsageSince", () => {
  it("reads usage from new assistant messages after offset", async () => {
    const filePath = path.join(tmpDir, "session.jsonl");

    // Pre-existing content (before our offset)
    const oldContent =
      [
        makeSessionHeader("session-1"),
        makeUserLine("old message"),
        makeAssistantLine({ totalTokens: 5000, costTotal: 0.01 }),
      ].join("\n") + "\n";
    await writeFile(filePath, oldContent);

    const offset = Buffer.byteLength(oldContent);

    // New content (after our offset)
    const newContent =
      [
        makeUserLine("new message", "user-2"),
        makeAssistantLine({
          totalTokens: 10000,
          input: 2000,
          output: 200,
          cacheRead: 7800,
          costTotal: 0.005,
          id: "msg-2",
        }),
      ].join("\n") + "\n";
    await appendFile(filePath, newContent);

    const usage = await readUsageSince(filePath, offset);

    expect(usage).not.toBeNull();
    expect(usage!.totalTokens).toBe(10000);
    expect(usage!.inputTokens).toBe(2000);
    expect(usage!.outputTokens).toBe(200);
    expect(usage!.cacheReadTokens).toBe(7800);
    expect(usage!.costDollars).toBeCloseTo(0.005, 6);
    expect(usage!.messageCount).toBe(1);
  });

  it("sums usage across multiple assistant messages in a turn", async () => {
    const filePath = path.join(tmpDir, "multi-turn.jsonl");
    await writeFile(filePath, "");

    const offset = 0;

    const content =
      [
        makeUserLine("do something complex"),
        makeAssistantLine({ totalTokens: 8000, costTotal: 0.004, id: "tool-call" }),
        JSON.stringify({
          type: "message",
          id: "tr-1",
          message: { role: "toolResult", content: "ok" },
        }),
        makeAssistantLine({ totalTokens: 9000, costTotal: 0.006, id: "final-resp" }),
      ].join("\n") + "\n";
    await appendFile(filePath, content);

    const usage = await readUsageSince(filePath, offset);

    expect(usage).not.toBeNull();
    expect(usage!.totalTokens).toBe(8000 + 9000);
    expect(usage!.costDollars).toBeCloseTo(0.004 + 0.006, 6);
    expect(usage!.messageCount).toBe(2);
  });

  it("returns null when no new data since offset", async () => {
    const filePath = path.join(tmpDir, "empty.jsonl");
    await writeFile(filePath, makeAssistantLine({}) + "\n");

    const offset = await getSessionFileOffset(filePath);
    const usage = await readUsageSince(filePath, offset);
    expect(usage).toBeNull();
  });

  it("returns null when file does not exist", async () => {
    const usage = await readUsageSince(path.join(tmpDir, "nope.jsonl"), 0);
    expect(usage).toBeNull();
  });

  it("skips user messages and non-message entries", async () => {
    const filePath = path.join(tmpDir, "mixed.jsonl");
    const content =
      [
        makeUserLine("hello"),
        JSON.stringify({ type: "thinking_level_change", id: "t-1" }),
        JSON.stringify({ type: "custom", customType: "model-snapshot", id: "c-1" }),
        makeAssistantLine({ totalTokens: 5000, costTotal: 0.002 }),
      ].join("\n") + "\n";
    await writeFile(filePath, content);

    const usage = await readUsageSince(filePath, 0);

    expect(usage).not.toBeNull();
    expect(usage!.totalTokens).toBe(5000);
    expect(usage!.messageCount).toBe(1);
  });

  it("skips assistant messages with zero totalTokens", async () => {
    const filePath = path.join(tmpDir, "zero.jsonl");
    const content =
      [
        makeAssistantLine({ totalTokens: 0, costTotal: 0 }),
        makeAssistantLine({ totalTokens: 3000, costTotal: 0.001, id: "msg-2" }),
      ].join("\n") + "\n";
    await writeFile(filePath, content);

    const usage = await readUsageSince(filePath, 0);

    expect(usage!.totalTokens).toBe(3000);
    expect(usage!.messageCount).toBe(1);
  });

  it("handles malformed JSON lines gracefully", async () => {
    const filePath = path.join(tmpDir, "malformed.jsonl");
    const content =
      [
        "not valid json {{{",
        makeAssistantLine({ totalTokens: 4000, costTotal: 0.002 }),
        "{incomplete",
      ].join("\n") + "\n";
    await writeFile(filePath, content);

    const usage = await readUsageSince(filePath, 0);
    expect(usage!.totalTokens).toBe(4000);
    expect(usage!.messageCount).toBe(1);
  });
});

describe("prepareUsageCapture", () => {
  it("captures usage from data written between prepare and read", async () => {
    const agentDir = path.join(stateDir, "agents", "test-agent", "sessions");
    await mkdir(agentDir, { recursive: true });

    const sessionId = "capture-session";
    const jsonlPath = path.join(agentDir, `${sessionId}.jsonl`);

    // Pre-existing session content
    const existingContent =
      [
        makeSessionHeader(sessionId),
        makeUserLine("old msg"),
        makeAssistantLine({ totalTokens: 5000, costTotal: 0.01 }),
      ].join("\n") + "\n";
    await writeFile(jsonlPath, existingContent);

    await writeFile(
      path.join(agentDir, "sessions.json"),
      JSON.stringify({
        "agent:test-agent:slack:direct:user1": { sessionId, sessionFile: jsonlPath },
      }),
    );

    // Prepare capture (snapshots current offset)
    const capture = await prepareUsageCapture(
      stateDir,
      "test-agent",
      "agent:test-agent:slack:direct:user1",
    );
    expect(capture).not.toBeNull();

    // Simulate OpenClaw writing new data (as if agent ran)
    const newContent =
      [
        makeUserLine("new msg", "user-new"),
        makeAssistantLine({
          totalTokens: 12000,
          input: 3000,
          output: 500,
          cacheRead: 8500,
          costTotal: 0.0072,
          id: "new-resp",
        }),
      ].join("\n") + "\n";
    await appendFile(jsonlPath, newContent);

    // Read captured usage
    const usage = await capture!();

    expect(usage).not.toBeNull();
    expect(usage!.totalTokens).toBe(12000);
    expect(usage!.inputTokens).toBe(3000);
    expect(usage!.outputTokens).toBe(500);
    expect(usage!.cacheReadTokens).toBe(8500);
    expect(usage!.costDollars).toBeCloseTo(0.0072, 6);
    expect(usage!.messageCount).toBe(1);
  });

  it("returns null capture when stateDir is empty", async () => {
    const capture = await prepareUsageCapture("", "agent", "key");
    expect(capture).toBeNull();
  });

  it("returns null capture when session cannot be resolved", async () => {
    const capture = await prepareUsageCapture(stateDir, "no-agent", "no-key");
    expect(capture).toBeNull();
  });

  it("returns null usage when no new data was written", async () => {
    const agentDir = path.join(stateDir, "agents", "idle-agent", "sessions");
    await mkdir(agentDir, { recursive: true });

    const sessionId = "idle-session";
    const jsonlPath = path.join(agentDir, `${sessionId}.jsonl`);
    await writeFile(jsonlPath, makeAssistantLine({ totalTokens: 100, costTotal: 0.001 }) + "\n");

    await writeFile(
      path.join(agentDir, "sessions.json"),
      JSON.stringify({
        "agent:idle-agent:slack:direct:u1": { sessionId, sessionFile: jsonlPath },
      }),
    );

    const capture = await prepareUsageCapture(
      stateDir,
      "idle-agent",
      "agent:idle-agent:slack:direct:u1",
    );
    expect(capture).not.toBeNull();

    // Don't write anything new
    const usage = await capture!();
    expect(usage).toBeNull();
  }, 20_000);
});
