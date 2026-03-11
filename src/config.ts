/**
 * ClawHive configuration — loaded from environment variables.
 */

import { existsSync } from "node:fs";
import path from "node:path";

export interface Config {
  port: number;
  logLevel: string;

  // Database
  databaseUrl: string;

  // OpenClaw gateway
  openclawGatewayUrl: string;
  openclawWsUrl: string;
  openclawGatewayToken: string;
  openclawTelegramWebhookInternalUrl: string;
  openclawSlackWebhookInternalUrl: string;

  // Auth
  jwtSecret: string;
  adminApiKey: string;
  allowPublicRegister: boolean;

  // Webhook verification secrets (inbound only — Router verifies signatures)
  slackSigningSecret: string;
  twilioAuthToken: string;
  telegramSecretToken: string;

  // OpenClaw state directory (for reading session usage data)
  openclawStateDir: string;

  // Security policy
  injectionPolicy: "block" | "warn";

  // Credential encryption
  credentialEncryptionKey: string;
}

/**
 * Auto-detect the OpenClaw state directory. Priority:
 * 1. OPENCLAW_STATE_DIR env var (explicit override)
 * 2. .openclaw-state in the current working directory (local dev)
 * 3. /root/.openclaw (container default)
 */
function resolveStateDir(): string {
  const explicit = process.env.OPENCLAW_STATE_DIR;
  if (explicit) return explicit;

  const localState = path.resolve(process.cwd(), ".openclaw-state");
  if (existsSync(localState)) return localState;

  const containerDefault = "/root/.openclaw";
  if (existsSync(containerDefault)) return containerDefault;

  return "";
}

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optionalEnv(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export function loadConfig(): Config {
  const gatewayUrl = optionalEnv("OPENCLAW_GATEWAY_URL", "http://localhost:18789");
  const wsUrlDefault = gatewayUrl.startsWith("https://")
    ? gatewayUrl.replace(/^https:\/\//, "wss://")
    : gatewayUrl.replace(/^http:\/\//, "ws://");

  return {
    port: parseInt(optionalEnv("PORT", "3000"), 10),
    logLevel: optionalEnv("LOG_LEVEL", "info"),

    databaseUrl: requireEnv("DATABASE_URL"),

    openclawGatewayUrl: gatewayUrl,
    openclawWsUrl: optionalEnv("OPENCLAW_WS_URL", wsUrlDefault),
    openclawGatewayToken: optionalEnv("OPENCLAW_GATEWAY_TOKEN", ""),
    openclawTelegramWebhookInternalUrl: optionalEnv(
      "OPENCLAW_TELEGRAM_INTERNAL_WEBHOOK_URL",
      "http://openclaw:8788/telegram-webhook",
    ),
    openclawSlackWebhookInternalUrl: optionalEnv(
      "OPENCLAW_SLACK_INTERNAL_WEBHOOK_URL",
      "http://openclaw:18789/slack/events",
    ),

    jwtSecret: requireEnv("JWT_SECRET"),
    adminApiKey: requireEnv("ADMIN_API_KEY"),
    allowPublicRegister: optionalEnv("ALLOW_PUBLIC_REGISTER", "false") === "true",

    slackSigningSecret: optionalEnv("SLACK_SIGNING_SECRET", ""),
    twilioAuthToken: optionalEnv("TWILIO_AUTH_TOKEN", ""),
    telegramSecretToken: optionalEnv("TELEGRAM_SECRET_TOKEN", ""),

    openclawStateDir: resolveStateDir(),

    injectionPolicy: optionalEnv("INJECTION_POLICY", "block") as "block" | "warn",

    credentialEncryptionKey: optionalEnv("CREDENTIAL_ENCRYPTION_KEY", ""),
  };
}
