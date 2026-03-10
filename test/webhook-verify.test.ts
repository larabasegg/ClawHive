/**
 * Tests for webhook signature verification.
 */

import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import { verifySlackSignature, verifyTelegramSecret } from "../src/security/verify.js";

describe("Slack signature verification", () => {
  const secret = "test-signing-secret";

  function makeSlackSignature(timestamp: string, body: string) {
    const basestring = `v0:${timestamp}:${body}`;
    const sig = crypto.createHmac("sha256", secret).update(basestring).digest("hex");
    return `v0=${sig}`;
  }

  it("accepts valid signature", () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const body = '{"type":"event_callback"}';
    const sig = makeSlackSignature(timestamp, body);
    expect(verifySlackSignature(secret, timestamp, sig, body)).toBe(true);
  });

  it("rejects invalid signature", () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const body = '{"type":"event_callback"}';
    expect(verifySlackSignature(secret, timestamp, "v0=bad", body)).toBe(false);
  });

  it("rejects stale timestamps (>5 min)", () => {
    const staleTs = String(Math.floor(Date.now() / 1000) - 400);
    const body = '{"type":"event_callback"}';
    const sig = makeSlackSignature(staleTs, body);
    expect(verifySlackSignature(secret, staleTs, sig, body)).toBe(false);
  });
});

describe("Telegram secret verification", () => {
  it("accepts matching secret", () => {
    expect(verifyTelegramSecret("my-secret", "my-secret")).toBe(true);
  });

  it("rejects mismatched secret", () => {
    expect(verifyTelegramSecret("my-secret", "wrong")).toBe(false);
  });

  it("rejects empty values", () => {
    expect(verifyTelegramSecret("", "something")).toBe(false);
    expect(verifyTelegramSecret("something", "")).toBe(false);
  });
});
