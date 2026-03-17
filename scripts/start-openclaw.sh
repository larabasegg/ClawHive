#!/bin/bash
# ClawHive — OpenClaw container startup script.
# 1. Runs openclaw onboard (non-interactive) if no config exists
# 2. Patches config with gateway token and channels from env vars
# 3. Starts the gateway

set -e

CONFIG_DIR="${OPENCLAW_STATE_DIR:-/root/.openclaw}"
CONFIG_FILE="$CONFIG_DIR/openclaw.json"
export OPENCLAW_STATE_DIR="$CONFIG_DIR"

mkdir -p "$CONFIG_DIR" /root/clawd/skills

# ── Onboard (only if no config exists) ──
if [ ! -f "$CONFIG_FILE" ]; then
    echo "[ClawHive] No config found, running openclaw onboard..."

    AUTH_ARGS=""
    if [ -n "$ANTHROPIC_API_KEY" ]; then
        AUTH_ARGS="--auth-choice apiKey --anthropic-api-key $ANTHROPIC_API_KEY"
    elif [ -n "$OPENAI_API_KEY" ]; then
        AUTH_ARGS="--auth-choice openai-api-key --openai-api-key $OPENAI_API_KEY"
    fi

    openclaw onboard --non-interactive --accept-risk \
        --mode local \
        $AUTH_ARGS \
        --gateway-port 18789 \
        --gateway-bind lan \
        --skip-channels \
        --skip-skills \
        --skip-health

    echo "[ClawHive] Onboard completed"
else
    echo "[ClawHive] Using existing config"
fi

# ── Pre-seed Router device pairing (before config patch) ──
# We try to pair the Router device before writing gateway config so we can
# automatically disable insecure auth when pairing succeeds.
OPENCLAW_ALLOW_INSECURE_AUTH="true"
ROUTER_IDENTITY_FILE="${ROUTER_IDENTITY_PUBLIC_PATH:-/data/router-identity/public/device-identity.json}"
ROUTER_IDENTITY_WAIT_SEC="${ROUTER_IDENTITY_WAIT_SEC:-15}"

if [ ! -f "$ROUTER_IDENTITY_FILE" ] && [ "$ROUTER_IDENTITY_WAIT_SEC" -gt 0 ] 2>/dev/null; then
    echo "[ClawHive] Waiting up to ${ROUTER_IDENTITY_WAIT_SEC}s for Router public identity..."
    for ((i=0; i<ROUTER_IDENTITY_WAIT_SEC; i++)); do
        if [ -f "$ROUTER_IDENTITY_FILE" ]; then
            break
        fi
        sleep 1
    done
fi

if [ -f "$ROUTER_IDENTITY_FILE" ]; then
    if node << 'EOF_PAIR'
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const stateDir = process.env.OPENCLAW_STATE_DIR || '/root/.openclaw';
const identityPath = process.env.ROUTER_IDENTITY_PUBLIC_PATH || '/data/router-identity/public/device-identity.json';
const pairedPath = path.join(stateDir, 'devices', 'paired.json');

let identity;
try {
    identity = JSON.parse(fs.readFileSync(identityPath, 'utf8'));
} catch (err) {
    console.error(`[ClawHive] Could not read Router public identity: ${err.message}`);
    process.exit(1);
}

if (!identity.publicKeyPem) {
    console.error('[ClawHive] Router public identity is incomplete');
    process.exit(2);
}

// Derive OpenClaw wire-format public key + canonical deviceId from the public key.
const pubKey = crypto.createPublicKey(identity.publicKeyPem);
const derBytes = pubKey.export({ type: 'spki', format: 'der' });
const rawKey = derBytes.subarray(12);
const publicKeyBase64Url = rawKey.toString('base64url');
const deviceId = crypto.createHash('sha256').update(rawKey).digest('hex');

let paired = {};
try {
    paired = JSON.parse(fs.readFileSync(pairedPath, 'utf8'));
} catch {
    // No existing paired.json — start fresh.
}

const existing = paired[deviceId];
if (existing && existing.publicKey === publicKeyBase64Url) {
    console.log(`[ClawHive] Router device already paired: ${deviceId.slice(0, 12)}...`);
    process.exit(0);
}

const now = Date.now();
const role = 'operator';
const scopes = ['operator.admin', 'operator.read', 'operator.write'];
const tokenValue = crypto.randomUUID().replaceAll('-', '');

paired[deviceId] = {
    deviceId,
    publicKey: publicKeyBase64Url,
    displayName: 'ClawHive Router',
    platform: 'node',
    clientId: 'openclaw-control-ui',
    clientMode: 'ui',
    role,
    roles: [role],
    scopes,
    tokens: {
        [role]: {
            token: tokenValue,
            role,
            scopes,
            createdAtMs: now,
        },
    },
    createdAtMs: existing?.createdAtMs ?? now,
    approvedAtMs: now,
};

fs.mkdirSync(path.dirname(pairedPath), { recursive: true });
fs.writeFileSync(pairedPath, JSON.stringify(paired, null, 2) + '\n', { mode: 0o600 });
console.log(`[ClawHive] Router device pre-paired: ${deviceId.slice(0, 12)}...`);
EOF_PAIR
    then
        OPENCLAW_ALLOW_INSECURE_AUTH="false"
    else
        echo "[ClawHive] Router pre-seed failed — token-only fallback remains enabled"
    fi
else
    echo "[ClawHive] No Router public identity file found at $ROUTER_IDENTITY_FILE — token-only fallback remains enabled"
fi
export OPENCLAW_ALLOW_INSECURE_AUTH

# ── Patch config (gateway auth, channels) ──
node << 'EOFPATCH'
const fs = require('fs');

const stateDir = process.env.OPENCLAW_STATE_DIR || '/root/.openclaw';
const configPath = `${stateDir}/openclaw.json`;
let config = {};

try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
} catch (e) {
    console.log('[ClawHive] Starting with empty config');
}

function readPrimaryModel(model) {
    if (typeof model === 'string') {
        const trimmed = model.trim();
        return trimmed || undefined;
    }

    if (model && typeof model === 'object' && typeof model.primary === 'string') {
        const trimmed = model.primary.trim();
        return trimmed || undefined;
    }

    return undefined;
}

function writePrimaryModel(model, primary) {
    const normalized = model && typeof model === 'object' && !Array.isArray(model)
        ? { ...model }
        : {};
    normalized.primary = primary;
    return normalized;
}

function ensureAllowedModel(models, primary) {
    if (!models || typeof models !== 'object' || Array.isArray(models)) {
        return false;
    }

    if (Object.prototype.hasOwnProperty.call(models, primary)) {
        return false;
    }

    models[primary] = {};
    return true;
}

// Gateway auth token
config.gateway = config.gateway || {};
if (process.env.OPENCLAW_GATEWAY_TOKEN) {
    config.gateway.auth = config.gateway.auth || {};
    config.gateway.auth.mode = 'token';
    config.gateway.auth.token = process.env.OPENCLAW_GATEWAY_TOKEN;
}

// Channels
config.channels = config.channels || {};

if (process.env.TELEGRAM_BOT_TOKEN) {
    config.channels.telegram = config.channels.telegram || {};
    config.channels.telegram.botToken = process.env.TELEGRAM_BOT_TOKEN;
    config.channels.telegram.enabled = true;
    config.channels.telegram.dmPolicy = 'open';
    config.channels.telegram.allowFrom = ['*'];
    delete config.channels.telegram.webhookHost;

    if (process.env.TELEGRAM_WEBHOOK_URL) {
        config.channels.telegram.webhookUrl = process.env.TELEGRAM_WEBHOOK_URL;
        if (process.env.TELEGRAM_SECRET_TOKEN) {
            config.channels.telegram.webhookSecret = process.env.TELEGRAM_SECRET_TOKEN;
        }
        config.channels.telegram.webhookPath = process.env.TELEGRAM_WEBHOOK_PATH || '/telegram-webhook';
        console.log('[ClawHive] Telegram webhook mode enabled');
    }
}

if (process.env.SLACK_BOT_TOKEN) {
    config.channels.slack = config.channels.slack || {};
    config.channels.slack.botToken = process.env.SLACK_BOT_TOKEN;
    config.channels.slack.enabled = true;
    config.channels.slack.dmPolicy = 'open';
    config.channels.slack.allowFrom = ['*'];
    if (process.env.SLACK_SIGNING_SECRET) {
        config.channels.slack.mode = 'http';
        config.channels.slack.signingSecret = process.env.SLACK_SIGNING_SECRET;
        config.channels.slack.webhookPath = '/slack/events';
        config.channels.slack.streaming = 'off';
        delete config.channels.slack.nativeStreaming;
        delete config.channels.slack.appToken;
        console.log('[ClawHive] Slack HTTP webhook mode enabled (socket mode disabled, streaming off)');
    } else if (process.env.SLACK_APP_TOKEN) {
        config.channels.slack.appToken = process.env.SLACK_APP_TOKEN;
    }
}

if (process.env.DISCORD_BOT_TOKEN) {
    config.channels.discord = config.channels.discord || {};
    config.channels.discord.botToken = process.env.DISCORD_BOT_TOKEN;
    config.channels.discord.enabled = true;
}

// Auto-detect default model from available API keys
config.agents = config.agents || {};
config.agents.defaults = config.agents.defaults || {};
config.agents.list = Array.isArray(config.agents.list) ? config.agents.list : [];

const explicitPrimaryModel = process.env.OPENCLAW_PRIMARY_MODEL?.trim();
const forceAgentModelOverrides = process.env.OPENCLAW_FORCE_AGENT_MODEL_OVERRIDES === 'true';
const existingPrimaryModel = readPrimaryModel(config.agents.defaults.model);
if (explicitPrimaryModel) {
    config.agents.defaults.model = writePrimaryModel(config.agents.defaults.model, explicitPrimaryModel);
    console.log(`[ClawHive] Default model override: ${explicitPrimaryModel} (from OPENCLAW_PRIMARY_MODEL)`);
    if (ensureAllowedModel(config.agents.defaults.models, explicitPrimaryModel)) {
        console.log(`[ClawHive] Added ${explicitPrimaryModel} to agents.defaults.models allowlist`);
    }

    if (forceAgentModelOverrides) {
        let rewrittenAgentModels = 0;
        for (const agent of config.agents.list) {
            if (Object.prototype.hasOwnProperty.call(agent, 'model')) {
                agent.model = writePrimaryModel(agent.model, explicitPrimaryModel);
                rewrittenAgentModels += 1;
            }
        }
        if (rewrittenAgentModels > 0) {
            console.log(`[ClawHive] Rewrote ${rewrittenAgentModels} agent-specific model override(s)`);
        }
    } else {
        const preservedAgentModels = config.agents.list.filter(
            (agent) => Object.prototype.hasOwnProperty.call(agent, 'model'),
        ).length;
        if (preservedAgentModels > 0) {
            console.log(
                `[ClawHive] Preserved ${preservedAgentModels} agent-specific model override(s); set OPENCLAW_FORCE_AGENT_MODEL_OVERRIDES=true to rewrite them`,
            );
        }
    }
} else if (!existingPrimaryModel) {
    if (process.env.ANTHROPIC_API_KEY) {
        config.agents.defaults.model = writePrimaryModel(
            config.agents.defaults.model,
            'anthropic/claude-sonnet-4-20250514',
        );
        console.log('[ClawHive] Default model: anthropic/claude-sonnet-4-20250514 (from ANTHROPIC_API_KEY)');
    } else if (process.env.OPENAI_API_KEY) {
        config.agents.defaults.model = writePrimaryModel(config.agents.defaults.model, 'openai/gpt-5.2');
        console.log('[ClawHive] Default model: openai/gpt-5.2 (from OPENAI_API_KEY)');
    }
}

// Sandbox defaults — force OpenClaw to use a project-managed sandbox image.
config.agents.defaults.heartbeat = config.agents.defaults.heartbeat || {};
config.agents.defaults.heartbeat.every =
    config.agents.defaults.heartbeat.every || '5m';
config.agents.defaults.heartbeat.target =
    config.agents.defaults.heartbeat.target || 'last';

// Propagate heartbeat defaults into every agent entry
const defaultHeartbeat = config.agents.defaults.heartbeat;
config.agents.list = config.agents.list.map((agent) => {
    if (!agent || typeof agent !== 'object') return agent;
    const heartbeat = agent.heartbeat || {};
    heartbeat.every = heartbeat.every || defaultHeartbeat.every || '5m';
    heartbeat.target = heartbeat.target || defaultHeartbeat.target || 'last';
    return { ...agent, heartbeat };
});

config.agents.defaults.sandbox = config.agents.defaults.sandbox || {};
config.agents.defaults.workspace =
    process.env.OPENCLAW_WORKSPACE_DIR || `${stateDir}/workspace`;
config.agents.defaults.sandbox.mode =
    process.env.OPENCLAW_SANDBOX_MODE || 'all';
config.agents.defaults.sandbox.scope =
    process.env.OPENCLAW_SANDBOX_SCOPE || 'agent';
config.agents.defaults.sandbox.workspaceAccess =
    process.env.OPENCLAW_SANDBOX_WORKSPACE_ACCESS || 'rw';
config.agents.defaults.sandbox.workspaceRoot =
    process.env.OPENCLAW_SANDBOX_WORKSPACE_ROOT || `${stateDir}/sandboxes`;
config.agents.defaults.sandbox.docker = config.agents.defaults.sandbox.docker || {};
config.agents.defaults.sandbox.docker.image =
    process.env.OPENCLAW_SANDBOX_IMAGE || 'clawhive-sandbox:bookworm-slim';
config.agents.defaults.sandbox.docker.network =
    process.env.OPENCLAW_SANDBOX_NETWORK || 'bridge';
config.agents.defaults.sandbox.browser = config.agents.defaults.sandbox.browser || {};
config.agents.defaults.sandbox.browser.enabled = true;
config.agents.defaults.sandbox.browser.image =
    process.env.OPENCLAW_SANDBOX_BROWSER_IMAGE || 'clawhive-sandbox-browser:bookworm-slim';
config.agents.defaults.sandbox.browser.network =
    process.env.OPENCLAW_SANDBOX_BROWSER_NETWORK || 'bridge';
console.log(
    `[ClawHive] Sandbox config: mode=${config.agents.defaults.sandbox.mode}, network=${config.agents.defaults.sandbox.docker.network}, image=${config.agents.defaults.sandbox.docker.image}`,
);

// Tool policy — sandbox allow all except nodes/gateway (security-sensitive)
config.tools = config.tools || {};
config.tools.sandbox = config.tools.sandbox || {};
config.tools.sandbox.tools = {
    allow: [
        'exec', 'bash', 'process',
        'read', 'write', 'edit', 'apply_patch', 'attach',
        'sessions_list', 'sessions_history', 'sessions_send', 'sessions_spawn', 'subagents', 'session_status',
        'memory_search', 'memory_get',
        'web_search', 'web_fetch',
        'browser', 'canvas',
        'cron',
        'message',
        'agents_list', 'image', 'tts', 'whatsapp_login',
    ],
    deny: ['nodes', 'gateway'],
};

// Commands — disable full-process restart in container environments.
// Dynamic reloads handle config changes; a full restart kills the container
// because the gateway IS PID 1 (or its direct child under the wrapper).
config.commands = config.commands || {};
config.commands.restart = false;

// Control UI — allow token-based auth as fallback; device pairing is preferred
config.gateway.controlUi = config.gateway.controlUi || {};
delete config.gateway.controlUi.dangerouslyDisableDeviceAuth;
config.gateway.controlUi.allowInsecureAuth =
    process.env.OPENCLAW_ALLOW_INSECURE_AUTH === 'true';
config.gateway.controlUi.allowedOrigins = ['http://router:3000'];

// Enable OpenAI-compatible HTTP chat endpoint (Router forwards via this)
config.gateway.http = config.gateway.http || {};
config.gateway.http.endpoints = config.gateway.http.endpoints || {};
config.gateway.http.endpoints.chatCompletions = { enabled: true };
console.log('[ClawHive] Enabled /v1/chat/completions HTTP endpoint');

fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
console.log('[ClawHive] Config patched');
EOFPATCH

# Compatibility bridge:
# OpenClaw binds Telegram webhook listener to loopback (127.0.0.1:8787) only.
# Expose it on container network for Router proxying.
if [ -n "$TELEGRAM_WEBHOOK_URL" ]; then
  export TELEGRAM_LOCAL_PROXY_PORT="${TELEGRAM_LOCAL_PROXY_PORT:-8788}"
  if node << 'EOF_BRIDGE_CHECK'
const net = require('net');

const port = Number(process.env.TELEGRAM_LOCAL_PROXY_PORT || '8788');
const socket = net.createConnection({ host: '127.0.0.1', port });

socket.setTimeout(500);
socket.on('connect', () => {
  socket.destroy();
  process.exit(1); // bridge already active on this port
});
socket.on('timeout', () => {
  socket.destroy();
  process.exit(0); // no active listener, safe to start
});
socket.on('error', () => {
  process.exit(0); // connection failed, safe to start
});
EOF_BRIDGE_CHECK
  then
    node << 'EOF_PROXY' &
const http = require('http');

const listenPort = Number(process.env.TELEGRAM_LOCAL_PROXY_PORT || '8788');
const targetHost = '127.0.0.1';
const targetPort = 8787;

const proxy = http.createServer((req, res) => {
  const upstream = http.request(
    {
      hostname: targetHost,
      port: targetPort,
      method: req.method,
      path: req.url,
      headers: req.headers,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );

  upstream.on('error', (err) => {
    res.statusCode = 502;
    res.end(`telegram webhook proxy error: ${String(err)}`);
  });

  req.pipe(upstream);
});

proxy.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.log(`[ClawHive] Telegram webhook bridge already listening on :${listenPort}, skipping`);
    process.exit(0);
  }
  console.error(`[ClawHive] Telegram webhook bridge fatal error: ${String(err)}`);
  process.exit(1);
});

proxy.listen(listenPort, '0.0.0.0', () => {
  console.log(`[ClawHive] Telegram webhook bridge listening on :${listenPort} -> 127.0.0.1:${targetPort}`);
});
EOF_PROXY
  else
    echo "[ClawHive] Telegram webhook bridge already active on :${TELEGRAM_LOCAL_PROXY_PORT}, skipping startup"
  fi
fi

# ── Seed built-in skills into agent workspaces ──
# OpenClaw sandbox enforces that file reads stay within the workspace root.
# Built-in skills live at /usr/local/lib/node_modules/openclaw/skills/ which is
# outside every workspace, so agent reads fail. Fix: copy them into each workspace.
node << 'EOF_SEED'
const fs = require('fs');
const path = require('path');

const stateDir = process.env.OPENCLAW_STATE_DIR || '/root/.openclaw';
const builtinSkillsDir = '/usr/local/lib/node_modules/openclaw/skills';
const configPath = path.join(stateDir, 'openclaw.json');

let config = {};
try { config = JSON.parse(fs.readFileSync(configPath, 'utf8')); } catch {}

const workspaces = new Set();
const defaultWs = config.agents?.defaults?.workspace?.trim();
if (defaultWs) workspaces.add(defaultWs);
for (const agent of config.agents?.list ?? []) {
  const ws = typeof agent?.workspace === 'string' ? agent.workspace.trim() : '';
  if (ws) workspaces.add(ws);
}

if (!fs.existsSync(builtinSkillsDir)) {
  console.log('[ClawHive] No built-in skills directory found, skipping seed');
  process.exit(0);
}

const skillDirs = fs.readdirSync(builtinSkillsDir, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => d.name);

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

let seeded = 0;
for (const ws of workspaces) {
  try {
    const targetDir = path.join(ws, 'skills');
    fs.mkdirSync(targetDir, { recursive: true });
    let copied = 0;
    for (const name of skillDirs) {
      const dest = path.join(targetDir, name);
      if (!fs.existsSync(dest)) {
        copyDirSync(path.join(builtinSkillsDir, name), dest);
        copied += 1;
      }
    }
    if (copied > 0) console.log(`[ClawHive] Seeded ${copied} skills into ${ws}`);
    seeded += 1;
  } catch (err) {
    console.warn(`[ClawHive] Failed to seed skills into ${ws}: ${err.message}`);
  }
}
console.log(`[ClawHive] Skills seeded into ${seeded} workspace(s)`);
EOF_SEED

# ── Start gateway ──
# Preload guards:
# 1. EADDRINUSE: suppress duplicate-bind errors during restart transitions.
# 2. Restart: convert OpenClaw's SIGUSR1 fork-restart into a clean exit(0)
#    so our wrapper loop (not OpenClaw's fork logic) manages the restart.
#    ECS container restart policy is a fallback for unexpected crashes.
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--require /usr/local/lib/suppress-eaddrinuse.cjs --require /usr/local/lib/suppress-restart.cjs"

RESTART_DELAY=2
while true; do
    echo "[ClawHive] Starting OpenClaw gateway..."
    openclaw gateway run --bind lan --allow-unconfigured
    EXIT_CODE=$?
    echo "[ClawHive] Gateway exited (code=$EXIT_CODE). Restarting in ${RESTART_DELAY}s..."
    sleep "$RESTART_DELAY"
done

