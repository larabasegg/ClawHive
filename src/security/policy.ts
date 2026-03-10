/**
 * Security policy — command blocklist, SSRF protection, file access control.
 */

/** High-risk commands that are always denied. */
const BLOCKED_COMMANDS = [
  "rm -rf /",
  "mkfs",
  "dd if=/dev",
  ":(){:|:&};:", // fork bomb
  "chmod -R 777 /",
];

/** Cloud metadata endpoints blocked for SSRF prevention. */
const BLOCKED_HOSTS = [
  "169.254.169.254", // AWS metadata
  "metadata.google", // GCP metadata
  "100.100.100.200", // Alibaba metadata
];

/** Sensitive file paths that should not be accessible. */
const SENSITIVE_PATHS = [
  "/etc/shadow",
  "/etc/passwd",
  "/root/.ssh",
  "/root/.aws",
  "/proc/self/environ",
];

export type PolicyDecision = { allowed: true } | { allowed: false; reason: string };

/**
 * Validate a command against the blocklist.
 */
export function validateCommand(command: string): PolicyDecision {
  const lower = command.toLowerCase().trim();
  for (const blocked of BLOCKED_COMMANDS) {
    if (lower.includes(blocked)) {
      return { allowed: false, reason: `Blocked command pattern: ${blocked}` };
    }
  }
  return { allowed: true };
}

/**
 * Validate network access against SSRF blocklist.
 */
export function validateNetworkAccess(url: string): PolicyDecision {
  const lower = url.toLowerCase();
  for (const host of BLOCKED_HOSTS) {
    if (lower.includes(host)) {
      return { allowed: false, reason: "Access to cloud metadata endpoints is blocked" };
    }
  }
  return { allowed: true };
}

/**
 * Validate file access against sensitive path blocklist.
 */
export function validateFileAccess(path: string): PolicyDecision {
  for (const sensitive of SENSITIVE_PATHS) {
    if (path.startsWith(sensitive)) {
      return { allowed: false, reason: `Access to sensitive path blocked: ${sensitive}` };
    }
  }
  return { allowed: true };
}
