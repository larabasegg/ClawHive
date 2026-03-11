/**
 * ClawHive Router — entry point.
 *
 * Boots the Router service: connects to PostgreSQL,
 * initializes the OpenClaw client, and starts the Hono HTTP server.
 */

import "dotenv/config";
import { serve } from "@hono/node-server";
import { loadConfig } from "./config.js";
import { createLogger } from "./observability/logger.js";
import { initPool, closePool } from "./db.js";

import { OpenClawClient } from "./openclaw/client.js";
import { loadOrCreateIdentity } from "./openclaw/device-identity.js";
import { createApp } from "./router/app.js";

const DEVICE_IDENTITY_PRIVATE_PATH =
  process.env.DEVICE_IDENTITY_PRIVATE_PATH ||
  "/home/clawhive/router-identity/private/device-identity.json";
const DEVICE_IDENTITY_PUBLIC_PATH =
  process.env.DEVICE_IDENTITY_PUBLIC_PATH ||
  "/home/clawhive/router-identity/public/device-identity.json";

async function main() {
  const config = loadConfig();
  const log = createLogger(config.logLevel);

  log.info({ port: config.port }, "Starting ClawHive Router...");

  // Initialize infrastructure
  await initPool(config.databaseUrl);

  // Load or create device identity for OpenClaw gateway authentication
  let deviceIdentity;
  try {
    deviceIdentity = loadOrCreateIdentity(DEVICE_IDENTITY_PRIVATE_PATH, {
      publicIdentityPath: DEVICE_IDENTITY_PUBLIC_PATH,
    });
    log.info({ deviceId: deviceIdentity.deviceId }, "Device identity loaded");
  } catch (err) {
    log.warn({ err }, "Failed to load device identity — falling back to token-only auth");
  }

  // Initialize OpenClaw client
  const openclaw = new OpenClawClient({
    gatewayUrl: config.openclawGatewayUrl,
    gatewayWsUrl: config.openclawWsUrl,
    gatewayToken: config.openclawGatewayToken,
    telegramWebhookInternalUrl: config.openclawTelegramWebhookInternalUrl,
    slackWebhookInternalUrl: config.openclawSlackWebhookInternalUrl,
    deviceIdentity,
  });

  // Check OpenClaw connectivity (non-blocking)
  openclaw.healthCheck().then((ok) => {
    if (ok) {
      log.info("OpenClaw gateway is reachable");
    } else {
      log.warn("OpenClaw gateway is not reachable — messages will fail until it's up");
    }
  });

  // Create and start server
  const app = createApp(config, openclaw);

  const server = serve({
    fetch: app.fetch,
    port: config.port,
  });

  log.info({ port: config.port }, `ClawHive Router listening on port ${config.port}`);

  // Graceful shutdown
  const shutdown = async () => {
    log.info("Shutting down...");
    server.close();
    await closePool();
    process.exit(0);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
