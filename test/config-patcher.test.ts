/**
 * Parity tests for OpenClaw config patcher.
 * Ensures extracted logic matches start_openclaw.sh behavior.
 */

import { describe, it, expect } from "vitest";
import {
  applyBaselinePatches,
  ensureAgentBinding,
  normalizeBindings,
  type OpenClawConfig,
} from "../src/openclaw/config-patcher.js";

describe("applyBaselinePatches", () => {
  it("sets multi-agent defaults on empty config", () => {
    const result = applyBaselinePatches({});
    expect(result.agents?.defaults?.sandbox?.scope).toBe("agent");
    expect(result.agents?.defaults?.sandbox?.workspaceAccess).toBe("rw");
    expect(result.agents?.defaults?.sandbox?.docker?.network).toBe("bridge");
    expect(result.agents?.defaults?.heartbeat?.every).toBe("5m");
    expect(result.agents?.defaults?.heartbeat?.target).toBe("last");
    expect(result.session?.scope).toBe("per-sender");
    expect(result.session?.dmScope).toBe("per-peer");
    expect(result.commands?.restart).toBe(true);
  });

  it("ensures main concierge agent exists", () => {
    const result = applyBaselinePatches({});
    const main = result.agents?.list?.find((a) => a.id === "main");
    expect(main).toBeDefined();
    expect(main?.default).toBe(true);
    expect(main?.name).toBe("Concierge");
  });

  it("sets gateway token when provided", () => {
    const result = applyBaselinePatches({}, { gatewayToken: "test-token" });
    expect(result.gateway?.auth?.token).toBe("test-token");
  });

  it("backfills workspace paths", () => {
    const config: OpenClawConfig = {
      agents: { list: [{ id: "user-abc" }] },
    };
    const result = applyBaselinePatches(config);
    const agent = result.agents?.list?.find((a) => a.id === "user-abc");
    expect(agent?.workspace).toBe("/root/.openclaw/workspace-user-abc");
  });
});

describe("ensureAgentBinding", () => {
  it("adds agent + binding for new user", () => {
    const config: OpenClawConfig = { agents: { list: [] }, bindings: [] };
    const changed = ensureAgentBinding(config, {
      agentId: "user-abc",
      userId: "ABC123",
      channels: ["slack"],
    });
    expect(changed).toBe(true);
    expect(config.agents?.list?.some((a) => a.id === "user-abc")).toBe(true);
    expect(config.bindings?.some((b) => b.agentId === "user-abc")).toBe(true);
  });

  it("uses canonical 'direct' kind (not legacy 'dm')", () => {
    const config: OpenClawConfig = { agents: { list: [] }, bindings: [] };
    ensureAgentBinding(config, {
      agentId: "user-abc",
      userId: "ABC123",
      channels: ["slack"],
    });
    const binding = config.bindings?.[0];
    expect(binding?.match?.peer?.kind).toBe("direct");
  });

  it("skips existing agent", () => {
    const config: OpenClawConfig = {
      agents: { list: [{ id: "user-abc", name: "ABC123" }] },
      bindings: [
        {
          agentId: "user-abc",
          match: { channel: "slack", peer: { kind: "direct", id: "ABC123" } },
        },
      ],
    };
    const changed = ensureAgentBinding(config, {
      agentId: "user-abc",
      userId: "ABC123",
      channels: ["slack"],
    });
    expect(changed).toBe(false);
  });
});

describe("normalizeBindings", () => {
  it("fixes legacy dm → direct", () => {
    const config: OpenClawConfig = {
      bindings: [
        { agentId: "user-abc", match: { channel: "slack", peer: { kind: "dm", id: "ABC123" } } },
      ],
    };
    const changed = normalizeBindings(config);
    expect(changed).toBe(true);
    expect(config.bindings?.[0]?.match?.peer?.kind).toBe("direct");
  });

  it("normalizes peer ID casing", () => {
    const config: OpenClawConfig = {
      bindings: [
        {
          agentId: "user-abc",
          match: { channel: "slack", peer: { kind: "direct", id: "abc123" } },
        },
      ],
    };
    const changed = normalizeBindings(config);
    expect(changed).toBe(true);
    expect(config.bindings?.[0]?.match?.peer?.id).toBe("ABC123");
  });

  it("returns false when nothing changes", () => {
    const config: OpenClawConfig = {
      bindings: [
        {
          agentId: "user-abc",
          match: { channel: "slack", peer: { kind: "direct", id: "ABC123" } },
        },
      ],
    };
    const changed = normalizeBindings(config);
    expect(changed).toBe(false);
  });
});
