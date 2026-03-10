/**
 * Tests for the device identity module used for OpenClaw gateway authentication.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID, createPublicKey, verify } from "node:crypto";
import {
  loadOrCreateIdentity,
  deriveDeviceId,
  publicKeyToBase64Url,
  signPayload,
  buildDeviceAuthPayload,
} from "../src/openclaw/device-identity.js";

function makeTempDir(): string {
  const dir = join(tmpdir(), `device-identity-test-${randomUUID()}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

describe("loadOrCreateIdentity", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = makeTempDir();
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("generates a new identity when file does not exist", () => {
    const filePath = join(tempDir, "identity.json");
    const identity = loadOrCreateIdentity(filePath);

    expect(identity.deviceId).toBeTruthy();
    expect(identity.deviceId).toMatch(/^[a-f0-9]{64}$/);
    expect(identity.publicKeyPem).toContain("BEGIN PUBLIC KEY");
    expect(identity.privateKeyPem).toContain("BEGIN PRIVATE KEY");
    expect(existsSync(filePath)).toBe(true);
  });

  it("returns the same identity on subsequent loads", () => {
    const filePath = join(tempDir, "identity.json");
    const first = loadOrCreateIdentity(filePath);
    const second = loadOrCreateIdentity(filePath);

    expect(second.deviceId).toBe(first.deviceId);
    expect(second.publicKeyPem).toBe(first.publicKeyPem);
    expect(second.privateKeyPem).toBe(first.privateKeyPem);
  });

  it("creates intermediate directories", () => {
    const filePath = join(tempDir, "nested", "deep", "identity.json");
    const identity = loadOrCreateIdentity(filePath);

    expect(identity.deviceId).toBeTruthy();
    expect(existsSync(filePath)).toBe(true);
  });

  it("regenerates if file is corrupt", () => {
    const filePath = join(tempDir, "identity.json");
    writeFileSync(filePath, "not json");
    const identity = loadOrCreateIdentity(filePath);

    expect(identity.deviceId).toMatch(/^[a-f0-9]{64}$/);
  });

  it("regenerates if file has wrong schema", () => {
    const filePath = join(tempDir, "identity.json");
    writeFileSync(filePath, JSON.stringify({ version: 2, foo: "bar" }));
    const identity = loadOrCreateIdentity(filePath);

    expect(identity.deviceId).toMatch(/^[a-f0-9]{64}$/);
  });

  it("re-derives deviceId if stored value is stale", () => {
    const filePath = join(tempDir, "identity.json");
    const identity = loadOrCreateIdentity(filePath);

    const stored = JSON.parse(readFileSync(filePath, "utf8"));
    stored.deviceId = "tampered-id";
    writeFileSync(filePath, JSON.stringify(stored));

    const reloaded = loadOrCreateIdentity(filePath);
    expect(reloaded.deviceId).toBe(identity.deviceId);
    expect(reloaded.deviceId).not.toBe("tampered-id");
    const rewritten = JSON.parse(readFileSync(filePath, "utf8"));
    expect(rewritten.deviceId).toBe(identity.deviceId);
  });

  it("writes public identity when public path is provided", () => {
    const privatePath = join(tempDir, "private", "identity.json");
    const publicPath = join(tempDir, "public", "identity.json");
    const identity = loadOrCreateIdentity(privatePath, { publicIdentityPath: publicPath });

    const publicIdentity = JSON.parse(readFileSync(publicPath, "utf8"));
    expect(publicIdentity.version).toBe(1);
    expect(publicIdentity.deviceId).toBe(identity.deviceId);
    expect(publicIdentity.publicKeyPem).toBe(identity.publicKeyPem);
    expect(typeof publicIdentity.createdAtMs).toBe("number");
    expect(publicIdentity.privateKeyPem).toBeUndefined();
  });

  it("refreshes public identity when loading existing private identity", () => {
    const privatePath = join(tempDir, "private", "identity.json");
    const publicPath = join(tempDir, "public", "identity.json");
    const identity = loadOrCreateIdentity(privatePath, { publicIdentityPath: publicPath });

    // Remove public file and ensure it is rebuilt from existing private file.
    rmSync(publicPath, { force: true });
    const reloaded = loadOrCreateIdentity(privatePath, { publicIdentityPath: publicPath });
    expect(reloaded.deviceId).toBe(identity.deviceId);
    expect(existsSync(publicPath)).toBe(true);
  });
});

describe("deriveDeviceId", () => {
  it("produces a 64-char hex SHA256 hash", () => {
    const filePath = join(makeTempDir(), "id.json");
    const identity = loadOrCreateIdentity(filePath);
    const id = deriveDeviceId(identity.publicKeyPem);

    expect(id).toMatch(/^[a-f0-9]{64}$/);
    expect(id).toBe(identity.deviceId);
  });

  it("is deterministic for the same key", () => {
    const filePath = join(makeTempDir(), "id.json");
    const identity = loadOrCreateIdentity(filePath);

    expect(deriveDeviceId(identity.publicKeyPem)).toBe(deriveDeviceId(identity.publicKeyPem));
  });
});

describe("publicKeyToBase64Url", () => {
  it("produces a 43-char base64url string (32 raw bytes)", () => {
    const filePath = join(makeTempDir(), "id.json");
    const identity = loadOrCreateIdentity(filePath);
    const b64 = publicKeyToBase64Url(identity.publicKeyPem);

    expect(b64).toMatch(/^[A-Za-z0-9_-]+$/);
    const rawBytes = Buffer.from(b64, "base64url");
    expect(rawBytes.length).toBe(32);
  });
});

describe("signPayload", () => {
  it("produces a non-empty base64url signature", () => {
    const filePath = join(makeTempDir(), "id.json");
    const identity = loadOrCreateIdentity(filePath);
    const sig = signPayload(identity.privateKeyPem, "test-payload");

    expect(sig).toBeTruthy();
    expect(sig).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("produces different signatures for different payloads", () => {
    const filePath = join(makeTempDir(), "id.json");
    const identity = loadOrCreateIdentity(filePath);

    const sig1 = signPayload(identity.privateKeyPem, "payload-a");
    const sig2 = signPayload(identity.privateKeyPem, "payload-b");
    expect(sig1).not.toBe(sig2);
  });

  it("produces verifiable signatures", () => {
    const filePath = join(makeTempDir(), "id.json");
    const identity = loadOrCreateIdentity(filePath);
    const payload = "verification-test";
    const sig = signPayload(identity.privateKeyPem, payload);

    const pubKey = createPublicKey(identity.publicKeyPem);
    const sigBuf = Buffer.from(sig, "base64url");
    const valid = verify(null, Buffer.from(payload, "utf8"), pubKey, sigBuf);
    expect(valid).toBe(true);
  });
});

describe("buildDeviceAuthPayload", () => {
  it("builds v1 payload without nonce", () => {
    const result = buildDeviceAuthPayload({
      deviceId: "abc123",
      clientId: "openclaw-control-ui",
      clientMode: "ui",
      role: "operator",
      scopes: ["operator.admin", "operator.read"],
      signedAtMs: 1700000000000,
      token: "my-token",
    });

    expect(result).toBe(
      "v1|abc123|openclaw-control-ui|ui|operator|operator.admin,operator.read|1700000000000|my-token",
    );
  });

  it("builds v2 payload with nonce", () => {
    const result = buildDeviceAuthPayload({
      deviceId: "abc123",
      clientId: "openclaw-control-ui",
      clientMode: "ui",
      role: "operator",
      scopes: ["operator.admin"],
      signedAtMs: 1700000000000,
      token: "my-token",
      nonce: "challenge-nonce-uuid",
    });

    expect(result).toBe(
      "v2|abc123|openclaw-control-ui|ui|operator|operator.admin|1700000000000|my-token|challenge-nonce-uuid",
    );
  });

  it("uses empty string when token is null", () => {
    const result = buildDeviceAuthPayload({
      deviceId: "abc123",
      clientId: "test",
      clientMode: "ui",
      role: "operator",
      scopes: [],
      signedAtMs: 1700000000000,
      token: null,
    });

    expect(result).toBe("v1|abc123|test|ui|operator||1700000000000|");
  });

  it("matches OpenClaw format for empty scopes", () => {
    const result = buildDeviceAuthPayload({
      deviceId: "d",
      clientId: "c",
      clientMode: "m",
      role: "r",
      scopes: [],
      signedAtMs: 0,
    });

    expect(result).toBe("v1|d|c|m|r||0|");
  });
});
