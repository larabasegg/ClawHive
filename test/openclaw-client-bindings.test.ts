import { describe, expect, it } from "vitest";
import { ensureAgentWorkspaceEntry, resolveAgentWorkspacePath } from "../src/openclaw/client.js";

describe("openclaw binding config helpers", () => {
  it("adds missing agent workspace entry under configured state dir", () => {
    const config: Record<string, unknown> = {
      agents: {
        defaults: {
          workspace: "/Users/test/ClawHive/.openclaw-state/workspace",
        },
        list: [],
      },
      bindings: [
        {
          agentId: "user-abc",
          match: {
            channel: "slack",
            peer: { kind: "dm", id: "U123" },
          },
        },
      ],
    };

    const changed = ensureAgentWorkspaceEntry(config, "user-abc", "U123");
    expect(changed).toBe(true);

    const list = (config.agents as { list?: Array<Record<string, unknown>> }).list ?? [];
    const entry = list.find((item) => item.id === "user-abc");
    expect(entry).toBeDefined();
    expect(entry?.workspace).toBe("/Users/test/ClawHive/.openclaw-state/workspace-user-abc");
  });

  it("does not modify config when agent entry already exists", () => {
    const config: Record<string, unknown> = {
      agents: {
        defaults: {
          workspace: "/Users/test/ClawHive/.openclaw-state/workspace",
        },
        list: [
          {
            id: "user-abc",
            name: "U123",
            workspace: "/Users/test/ClawHive/.openclaw-state/workspace-user-abc",
          },
        ],
      },
    };

    const changed = ensureAgentWorkspaceEntry(config, "user-abc", "U123");
    expect(changed).toBe(false);
  });

  it("resolves existing configured workspace for an agent", () => {
    const config: Record<string, unknown> = {
      agents: {
        defaults: {
          workspace: "/Users/test/ClawHive/.openclaw-state/workspace",
        },
        list: [
          {
            id: "user-abc",
            workspace: "/custom/workspaces/user-abc",
          },
        ],
      },
    };

    const workspace = resolveAgentWorkspacePath(config, "user-abc");
    expect(workspace).toBe("/custom/workspaces/user-abc");
  });

  it("falls back to state-dir workspace path when agent entry has no workspace", () => {
    const config: Record<string, unknown> = {
      agents: {
        defaults: {
          workspace: "/Users/test/ClawHive/.openclaw-state/workspace",
        },
        list: [{ id: "user-abc" }],
      },
    };

    const workspace = resolveAgentWorkspacePath(config, "user-abc");
    expect(workspace).toBe("/Users/test/ClawHive/.openclaw-state/workspace-user-abc");
  });
});
