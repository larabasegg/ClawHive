/**
 * OpenClaw config patcher — extracted from start_openclaw.sh config mutation logic.
 *
 * This is the first safe extraction target: pure JSON-in → JSON-out functions
 * with no side effects, fully testable.
 */

export interface OpenClawConfig {
  gateway?: {
    port?: number;
    mode?: string;
    trustedProxies?: string[];
    auth?: { token?: string };
    controlUi?: { allowInsecureAuth?: boolean };
  };
  commands?: { restart?: boolean };
  channels?: Record<string, unknown>;
  agents?: {
    defaults?: {
      heartbeat?: {
        every?: string;
        target?: string;
      };
      sandbox?: {
        scope?: string;
        workspaceAccess?: string;
        docker?: { network?: string };
      };
      model?: OpenClawModelConfig;
      models?: Record<string, unknown>;
      compaction?: Record<string, unknown>;
    };
    list?: Array<{
      id: string;
      name?: string;
      default?: boolean;
      workspace?: string;
      model?: OpenClawModelConfig;
      heartbeat?: { every?: string; target?: string };
    }>;
  };
  bindings?: Array<{
    agentId: string;
    match?: {
      channel?: string;
      peer?: { kind?: string; id?: string };
    };
  }>;
  session?: { scope?: string; dmScope?: string };
  models?: Record<string, unknown>;
}

export type OpenClawModelConfig =
  | string
  | {
      primary?: string;
      [key: string]: unknown;
    };

function readPrimaryModel(model: OpenClawModelConfig | undefined): string | undefined {
  if (typeof model === "string") {
    const trimmed = model.trim();
    return trimmed || undefined;
  }

  if (model && typeof model === "object" && typeof model.primary === "string") {
    const trimmed = model.primary.trim();
    return trimmed || undefined;
  }

  return undefined;
}

function writePrimaryModel(
  model: OpenClawModelConfig | undefined,
  primary: string,
): Exclude<OpenClawModelConfig, string> {
  const normalized =
    model && typeof model === "object" && !Array.isArray(model) ? structuredClone(model) : {};
  normalized.primary = primary;
  return normalized;
}

function ensureAllowedModel(models: Record<string, unknown> | undefined, primary: string): void {
  if (!models || primary in models) return;
  models[primary] = {};
}

/**
 * Apply ClawHive baseline config patches to an OpenClaw config.
 * Ensures multi-agent defaults, session isolation, and gateway auth are set.
 */
export function applyBaselinePatches(
  config: OpenClawConfig,
  opts: {
    gatewayToken?: string;
    stateDir?: string;
    primaryModel?: string;
    hasAnthropicApiKey?: boolean;
    hasOpenAiApiKey?: boolean;
    forceAgentModelOverrides?: boolean;
  } = {},
): OpenClawConfig {
  const stateDir = opts.stateDir ?? "/root/.openclaw";
  const c = structuredClone(config);

  // Gateway
  c.gateway = c.gateway ?? {};
  c.gateway.port = 18789;
  c.gateway.mode = "local";

  // Enable external SIGUSR1 restart (required for auto-registration)
  c.commands = c.commands ?? {};
  c.commands.restart = true;

  // Gateway auth token
  if (opts.gatewayToken) {
    c.gateway.auth = c.gateway.auth ?? {};
    c.gateway.auth.token = opts.gatewayToken;
  }

  // Multi-agent defaults
  c.agents = c.agents ?? {};
  c.agents.defaults = c.agents.defaults ?? {};
  c.agents.list = c.agents.list ?? [];

  const explicitPrimaryModel = opts.primaryModel?.trim();
  const existingPrimaryModel = readPrimaryModel(c.agents.defaults.model);
  if (explicitPrimaryModel) {
    c.agents.defaults.model = writePrimaryModel(c.agents.defaults.model, explicitPrimaryModel);
    ensureAllowedModel(c.agents.defaults.models, explicitPrimaryModel);

    if (opts.forceAgentModelOverrides) {
      for (const agent of c.agents.list) {
        if (Object.hasOwn(agent, "model")) {
          agent.model = writePrimaryModel(agent.model, explicitPrimaryModel);
        }
      }
    }
  } else if (!existingPrimaryModel) {
    if (opts.hasAnthropicApiKey) {
      c.agents.defaults.model = writePrimaryModel(
        c.agents.defaults.model,
        "anthropic/claude-sonnet-4-20250514",
      );
    } else if (opts.hasOpenAiApiKey) {
      c.agents.defaults.model = writePrimaryModel(c.agents.defaults.model, "openai/gpt-5.2");
    }
  }

  c.agents.defaults.heartbeat = c.agents.defaults.heartbeat ?? {};
  c.agents.defaults.heartbeat.every = c.agents.defaults.heartbeat.every ?? "5m";
  c.agents.defaults.heartbeat.target = c.agents.defaults.heartbeat.target ?? "last";

  c.agents.defaults.sandbox = c.agents.defaults.sandbox ?? {};
  c.agents.defaults.sandbox.scope = "agent";
  c.agents.defaults.sandbox.workspaceAccess = "rw";
  c.agents.defaults.sandbox.docker = c.agents.defaults.sandbox.docker ?? {};
  c.agents.defaults.sandbox.docker.network = "bridge";

  // Session isolation
  c.session = c.session ?? {};
  c.session.scope = "per-sender";
  c.session.dmScope = "per-peer";

  // Ensure "main" (concierge) agent exists
  let mainAgent = c.agents.list.find((a) => a.id === "main");
  if (!mainAgent) {
    mainAgent = { id: "main" };
    c.agents.list.unshift(mainAgent);
  }
  mainAgent.default = true;
  mainAgent.name = mainAgent.name ?? "Concierge";
  mainAgent.workspace = mainAgent.workspace ?? `${stateDir}/workspace`;

  // Backfill workspace paths
  for (const agent of c.agents.list) {
    if (!agent.workspace) {
      agent.workspace =
        agent.id === "main" ? `${stateDir}/workspace` : `${stateDir}/workspace-${agent.id}`;
    }
  }

  // Populate per-agent heartbeat from defaults
  const defaultHeartbeat = c.agents.defaults.heartbeat;
  c.agents.list = c.agents.list.map((agent) => {
    if (!agent || typeof agent !== "object") return agent;
    const heartbeat = agent.heartbeat ?? {};
    heartbeat.every = heartbeat.every ?? defaultHeartbeat?.every ?? "5m";
    heartbeat.target = heartbeat.target ?? defaultHeartbeat?.target ?? "last";
    return { ...agent, heartbeat };
  });

  c.bindings = c.bindings ?? [];

  return c;
}

/**
 * Ensure an agent entry and binding exist for a user.
 * Uses canonical "direct" kind (not legacy "dm").
 *
 * Returns true if config was modified.
 */
export function ensureAgentBinding(
  config: OpenClawConfig,
  opts: {
    agentId: string;
    userId: string;
    channels: string[];
    stateDir?: string;
  },
): boolean {
  const stateDir = opts.stateDir ?? "/root/.openclaw";
  let changed = false;

  config.agents = config.agents ?? {};
  config.agents.list = config.agents.list ?? [];
  config.bindings = config.bindings ?? [];

  // Add agent if missing
  if (!config.agents.list.some((a) => a.id === opts.agentId)) {
    config.agents.list.push({
      id: opts.agentId,
      name: opts.userId,
      workspace: `${stateDir}/workspace-${opts.agentId}`,
    });
    changed = true;
  }

  // Add bindings per channel (using canonical "direct" kind)
  for (const channel of opts.channels) {
    const exists = config.bindings.some(
      (b) =>
        b.agentId === opts.agentId &&
        b.match?.channel === channel &&
        b.match?.peer?.id?.toLowerCase() === opts.userId.toLowerCase(),
    );
    if (!exists) {
      config.bindings.push({
        agentId: opts.agentId,
        match: {
          channel,
          peer: { kind: "direct", id: opts.userId },
        },
      });
      changed = true;
    }
  }

  return changed;
}

/**
 * Normalize legacy bindings: fix peer.kind "dm" → "direct", fix casing.
 * Returns true if any bindings were modified.
 */
export function normalizeBindings(config: OpenClawConfig): boolean {
  let changed = false;

  for (const binding of config.bindings ?? []) {
    if (binding.match?.peer) {
      // Fix legacy "dm" → canonical "direct"
      if (binding.match.peer.kind === "dm") {
        binding.match.peer.kind = "direct";
        changed = true;
      }
      // Normalize peer ID casing (Slack sends uppercase)
      if (binding.match.peer.id) {
        const upper = binding.match.peer.id.toUpperCase();
        if (upper !== binding.match.peer.id) {
          binding.match.peer.id = upper;
          changed = true;
        }
      }
    }
  }

  return changed;
}
