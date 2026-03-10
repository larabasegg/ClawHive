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
      model?: { primary?: string };
      compaction?: Record<string, unknown>;
    };
    list?: Array<{
      id: string;
      name?: string;
      default?: boolean;
      workspace?: string;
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

/**
 * Apply ClawGate baseline config patches to an OpenClaw config.
 * Ensures multi-agent defaults, session isolation, and gateway auth are set.
 */
export function applyBaselinePatches(
  config: OpenClawConfig,
  opts: {
    gatewayToken?: string;
    stateDir?: string;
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
  c.agents.list = c.agents.list ?? [];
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
