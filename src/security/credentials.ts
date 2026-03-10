/**
 * Credential leak detection and sanitization.
 */

/** Known API key prefixes that indicate leaked credentials. */
const KEY_PATTERNS = [
  "sk-", // OpenAI, Anthropic
  "xoxb-", // Slack bot token
  "xoxp-", // Slack user token
  "ghp_", // GitHub personal access token
  "gho_", // GitHub OAuth token
  "AKIA", // AWS access key
  "eyJ", // JWT token prefix (base64 of `{"`)
  "whsec_", // Webhook secret prefix
  "sk-ant-", // Anthropic specific
];

/**
 * Check if text contains any known secrets (exact substring match).
 */
export function checkLeak(text: string, knownSecrets: string[]): boolean {
  for (const secret of knownSecrets) {
    if (secret.length >= 8 && text.includes(secret)) {
      return true;
    }
  }
  return false;
}

/**
 * Sanitize text by replacing known secrets with [REDACTED].
 */
export function sanitize(text: string, knownSecrets: string[]): string {
  let result = text;
  for (const secret of knownSecrets) {
    if (secret.length >= 8) {
      result = result.replaceAll(secret, "[REDACTED]");
    }
  }
  return result;
}

/**
 * Check if text looks like it might contain an API key pattern.
 */
export function detectKeyPattern(text: string): boolean {
  return KEY_PATTERNS.some((prefix) => text.includes(prefix));
}
