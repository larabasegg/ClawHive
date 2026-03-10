/**
 * Narrow EADDRINUSE guard for OpenClaw Telegram webhook duplicate binds.
 *
 * Why this exists:
 * - In webhook mode, OpenClaw's Telegram monitor can trigger an extra start cycle.
 * - The duplicate start attempts to bind 127.0.0.1:8787 again.
 * - That EADDRINUSE can crash the whole process.
 *
 * Guardrails:
 * - Only applies to listen() calls targeting port 8787.
 * - Only suppresses EADDRINUSE for port 8787.
 * - All other errors preserve normal crash/handler behavior.
 */
"use strict";

const net = require("net");

const TELEGRAM_WEBHOOK_PORT = 8787;
const PATCH_SENTINEL = Symbol.for("clawgate.listenPatchInstalled");

function getListenPort(args) {
  const first = args[0];
  if (typeof first === "number") return first;
  if (first && typeof first === "object" && typeof first.port === "number") {
    return first.port;
  }
  return null;
}

if (!net.Server.prototype[PATCH_SENTINEL]) {
  const originalListen = net.Server.prototype.listen;

  net.Server.prototype.listen = function patchedListen(...args) {
    const targetPort = getListenPort(args);
    if (targetPort !== TELEGRAM_WEBHOOK_PORT) {
      return originalListen.apply(this, args);
    }

    const server = this;
    const guard = (err) => {
      const errPort = typeof err?.port === "number" ? err.port : targetPort;
      if (err?.code === "EADDRINUSE" && errPort === TELEGRAM_WEBHOOK_PORT) {
        const ts = new Date().toISOString();
        console.error(
          `${ts} [ClawGate] Suppressed EADDRINUSE for telegram webhook port ${TELEGRAM_WEBHOOK_PORT} (duplicate bind)`,
        );
        // Stop handling subsequent errors for this server from this guard.
        server.off("error", guard);
        return;
      }

      // Not our target case: remove guard and preserve normal behavior.
      server.off("error", guard);
      if (server.listenerCount("error") > 0) {
        server.emit("error", err);
      } else {
        process.nextTick(() => {
          throw err;
        });
      }
    };

    server.on("error", guard);
    server.once("listening", () => {
      server.off("error", guard);
    });

    return originalListen.apply(server, args);
  };

  net.Server.prototype[PATCH_SENTINEL] = true;
}
