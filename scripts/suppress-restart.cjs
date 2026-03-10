/**
 * Convert OpenClaw's in-process SIGUSR1 restart into a clean exit.
 *
 * Why this exists:
 * - When config changes arrive via WS RPC (config.patch), the gateway sends
 *   itself SIGUSR1 to trigger a full process restart (fork + exec + exit).
 * - The internal restart spawns a child process BEFORE the parent exits,
 *   which conflicts with the wrapper loop in start-openclaw.sh.
 * - By intercepting SIGUSR1 and exiting cleanly, we let the wrapper loop
 *   handle the restart — no orphaned children, no port conflicts.
 * - The fresh gateway start properly re-initialises all agent sandboxes.
 */
"use strict";

const PATCH_SENTINEL = Symbol.for("clawgate.restartPatchInstalled");

if (!process[PATCH_SENTINEL]) {
  const originalOn = process.on.bind(process);
  const originalAddListener = process.addListener.bind(process);

  const exitHandler = () => {
    const ts = new Date().toISOString();
    console.log(`${ts} [ClawGate] SIGUSR1 received — exiting for wrapper-managed restart`);
    process.exit(0);
  };

  function patchedOn(event, listener) {
    if (event === "SIGUSR1" && typeof listener === "function") {
      return originalOn("SIGUSR1", exitHandler);
    }
    return originalOn(event, listener);
  }

  function patchedAddListener(event, listener) {
    if (event === "SIGUSR1" && typeof listener === "function") {
      return originalAddListener("SIGUSR1", exitHandler);
    }
    return originalAddListener(event, listener);
  }

  process.on = patchedOn;
  process.addListener = patchedAddListener;
  process[PATCH_SENTINEL] = true;
}
