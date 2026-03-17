/**
 * Parity tests for OpenClaw config patcher.
 * Ensures extracted logic matches start_openclaw.sh behavior.
 */

import { describe, it, expect } from "vitest";
import {
  applyBaselinePatches,
  ensureAgentBinding,
  type OpenClawModelConfig,
  normalizeBindings,
  type OpenClawConfig,
} from "../src/openclaw/config-patcher.js";

function primaryModel(model: OpenClawModelConfig | undefined): string | undefined {
  return typeof model === "string" ? model : model?.primary;
}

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

  it("uses an explicit primary model override when provided", () => {
    const result = applyBaselinePatches({}, { primaryModel: "openai/gpt-4.1" });
    expect(primaryModel(result.agents?.defaults?.model)).toBe("openai/gpt-4.1");
  });

  it("uses an explicit primary model override over an existing configured model", () => {
    const result = applyBaselinePatches(
      {
        agents: {
          defaults: {
            model: { primary: "anthropic/claude-3-7-sonnet-latest" },
          },
        },
      },
      {
        primaryModel: "openai/gpt-4.1",
        hasAnthropicApiKey: true,
        hasOpenAiApiKey: true,
      },
    );
    expect(primaryModel(result.agents?.defaults?.model)).toBe("openai/gpt-4.1");
  });

  it("normalizes string-form model config when applying an explicit override", () => {
    const result = applyBaselinePatches(
      {
        agents: {
          defaults: {
            model: "openai/gpt-5.1-codex",
          },
        },
      } as OpenClawConfig,
      { primaryModel: "openai/gpt-5.2" },
    );
    expect(result.agents?.defaults?.model).toEqual({ primary: "openai/gpt-5.2" });
  });

  it("adds the explicit override model to an existing allowlist", () => {
    const result = applyBaselinePatches(
      {
        agents: {
          defaults: {
            model: { primary: "openai/gpt-5.1-codex" },
            models: {
              "openai/gpt-5.1-codex": { alias: "Codex" },
            },
          },
        },
      } as OpenClawConfig,
      { primaryModel: "openai/gpt-5.2" },
    );
    expect(result.agents?.defaults?.models).toMatchObject({
      "openai/gpt-5.1-codex": { alias: "Codex" },
      "openai/gpt-5.2": {},
    });
  });

  it("preserves per-agent model overrides by default", () => {
    const result = applyBaselinePatches(
      {
        agents: {
          defaults: {
            model: { primary: "openai/gpt-5.1-codex" },
          },
          list: [
            {
              id: "main",
              model: { primary: "anthropic/claude-3-7-sonnet-latest" },
            },
          ],
        },
      } as OpenClawConfig,
      { primaryModel: "openai/gpt-5.2" },
    );
    expect(primaryModel(result.agents?.defaults?.model)).toBe("openai/gpt-5.2");
    expect(result.agents?.list?.[0]?.model).toEqual({
      primary: "anthropic/claude-3-7-sonnet-latest",
    });
  });

  it("forces per-agent model overrides when explicitly requested", () => {
    const result = applyBaselinePatches(
      {
        agents: {
          defaults: {
            model: { primary: "openai/gpt-5.1-codex" },
          },
          list: [
            {
              id: "main",
              model: { primary: "anthropic/claude-3-7-sonnet-latest" },
            },
            {
              id: "secondary",
              model: "openai/gpt-5.1-codex",
            },
          ],
        },
      } as OpenClawConfig,
      {
        primaryModel: "openai/gpt-5.2",
        forceAgentModelOverrides: true,
      },
    );
    expect(result.agents?.list?.map((agent) => agent.model)).toEqual([
      { primary: "openai/gpt-5.2" },
      { primary: "openai/gpt-5.2" },
    ]);
  });

  it("populates heartbeat on each agent in the list", () => {
    const config: OpenClawConfig = {
      agents: { list: [{ id: "user-abc" }, { id: "user-def" }] },
    };
    const result = applyBaselinePatches(config);
    for (const agent of result.agents?.list ?? []) {
      expect(agent.heartbeat?.every).toBe("5m");
      expect(agent.heartbeat?.target).toBe("last");
    }
  });

  it("preserves existing per-agent heartbeat values", () => {
    const config: OpenClawConfig = {
      agents: {
        list: [{ id: "user-abc", heartbeat: { every: "10m", target: "all" } }],
      },
    } as OpenClawConfig;
    const result = applyBaselinePatches(config);
    const agent = result.agents?.list?.find((a) => a.id === "user-abc");
    expect(agent?.heartbeat?.every).toBe("10m");
    expect(agent?.heartbeat?.target).toBe("all");
  });

  it("inherits heartbeat defaults when agent has partial heartbeat config", () => {
    const config: OpenClawConfig = {
      agents: {
        defaults: { heartbeat: { every: "3m", target: "last" } },
        list: [{ id: "user-abc", heartbeat: { every: "7m" } }],
      },
    } as OpenClawConfig;
    const result = applyBaselinePatches(config);
    const agent = result.agents?.list?.find((a) => a.id === "user-abc");
    expect(agent?.heartbeat?.every).toBe("7m");
    expect(agent?.heartbeat?.target).toBe("last");
  });

  it("falls back to Anthropic when no explicit model is provided", () => {
    const result = applyBaselinePatches({}, { hasAnthropicApiKey: true });
    expect(primaryModel(result.agents?.defaults?.model)).toBe("anthropic/claude-sonnet-4-20250514");
  });

  it("falls back to OpenAI when no explicit model is provided", () => {
    const result = applyBaselinePatches({}, { hasOpenAiApiKey: true });
    expect(primaryModel(result.agents?.defaults?.model)).toBe("openai/gpt-5.2");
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
