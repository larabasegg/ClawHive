/**
 * Webhook signature verification for each channel provider.
 */

import crypto from "node:crypto";

/**
 * Verify Slack webhook request signature.
 * See: https://api.slack.com/authentication/verifying-requests-from-slack
 */
export function verifySlackSignature(
  signingSecret: string,
  timestamp: string,
  signature: string,
  rawBody: string,
): boolean {
  if (!signingSecret || !timestamp || !signature || !rawBody) return false;

  // Reject requests older than 5 minutes
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - parseInt(timestamp, 10)) > 300) return false;

  const basestring = `v0:${timestamp}:${rawBody}`;
  const expected = `v0=${crypto.createHmac("sha256", signingSecret).update(basestring).digest("hex")}`;
  return timingSafeEqual(expected, signature);
}

/**
 * Verify Twilio webhook request signature (for WhatsApp).
 * See: https://www.twilio.com/docs/usage/security#validating-requests
 */
export function verifyTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
  signature: string,
): boolean {
  if (!authToken || !url || !signature) return false;

  // Build data string: URL + sorted params
  const sortedKeys = Object.keys(params).sort();
  let data = url;
  for (const key of sortedKeys) {
    data += key + params[key];
  }

  const expected = crypto.createHmac("sha1", authToken).update(data).digest("base64");
  return timingSafeEqual(expected, signature);
}

/**
 * Verify Telegram webhook secret token.
 * See: https://core.telegram.org/bots/api#setwebhook (secret_token param)
 */
export function verifyTelegramSecret(expectedSecret: string, receivedSecret: string): boolean {
  if (!expectedSecret || !receivedSecret) return false;
  return timingSafeEqual(expectedSecret, receivedSecret);
}

/**
 * Constant-time string comparison.
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
