/**
 * Device identity for OpenClaw gateway authentication.
 *
 * Generates and persists an Ed25519 keypair that the Router uses to
 * cryptographically identify itself to the OpenClaw gateway, replacing
 * the insecure `dangerouslyDisableDeviceAuth` bypass.
 *
 * The identity file is stored on a shared volume so the OpenClaw startup
 * script can pre-seed the pairing store before the gateway starts.
 */

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface DeviceIdentity {
  deviceId: string;
  publicKeyPem: string;
  privateKeyPem: string;
}

interface StoredIdentity {
  version: 1;
  deviceId: string;
  publicKeyPem: string;
  privateKeyPem: string;
  createdAtMs: number;
}

export interface PublicDeviceIdentity {
  version: 1;
  deviceId: string;
  publicKeyPem: string;
  createdAtMs: number;
}

export interface LoadIdentityOptions {
  publicIdentityPath?: string;
}

function extractRawPublicKey(publicKeyPem: string): Buffer {
  const key = createPublicKey(publicKeyPem);
  const der = key.export({ type: "spki", format: "der" });
  // Ed25519 SPKI DER is 44 bytes: 12-byte header + 32-byte raw key
  return der.subarray(12);
}

export function deriveDeviceId(publicKeyPem: string): string {
  return createHash("sha256").update(extractRawPublicKey(publicKeyPem)).digest("hex");
}

export function publicKeyToBase64Url(publicKeyPem: string): string {
  return extractRawPublicKey(publicKeyPem).toString("base64url");
}

export function signPayload(privateKeyPem: string, payload: string): string {
  const key = createPrivateKey(privateKeyPem);
  return sign(null, Buffer.from(payload, "utf8"), key).toString("base64url");
}

export interface DeviceAuthPayloadParams {
  deviceId: string;
  clientId: string;
  clientMode: string;
  role: string;
  scopes: string[];
  signedAtMs: number;
  token?: string | null;
  nonce?: string | null;
}

/**
 * Build the pipe-delimited payload string that gets signed for device auth.
 * Matches OpenClaw's `buildDeviceAuthPayload` exactly.
 */
export function buildDeviceAuthPayload(params: DeviceAuthPayloadParams): string {
  const version = params.nonce ? "v2" : "v1";
  const base = [
    version,
    params.deviceId,
    params.clientId,
    params.clientMode,
    params.role,
    params.scopes.join(","),
    String(params.signedAtMs),
    params.token ?? "",
  ];
  if (version === "v2") {
    base.push(params.nonce ?? "");
  }
  return base.join("|");
}

function writeIdentityFile(filePath: string, identity: StoredIdentity): void {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  writeFileSync(filePath, JSON.stringify(identity, null, 2) + "\n", { mode: 0o600 });
}

export function writePublicIdentity(
  filePath: string,
  identity: DeviceIdentity,
  createdAtMs = Date.now(),
): void {
  const publicIdentity: PublicDeviceIdentity = {
    version: 1,
    deviceId: identity.deviceId,
    publicKeyPem: identity.publicKeyPem,
    createdAtMs,
  };
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  writeFileSync(filePath, JSON.stringify(publicIdentity, null, 2) + "\n", { mode: 0o600 });
}

function generateIdentity(): DeviceIdentity {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return {
    deviceId: deriveDeviceId(publicKeyPem),
    publicKeyPem,
    privateKeyPem,
  };
}

/**
 * Load an existing device identity from disk, or generate and persist a new one.
 * File permissions are set to 0600 (owner read/write only).
 */
export function loadOrCreateIdentity(
  filePath: string,
  opts: LoadIdentityOptions = {},
): DeviceIdentity {
  try {
    if (existsSync(filePath)) {
      const raw = readFileSync(filePath, "utf8");
      const stored: StoredIdentity = JSON.parse(raw);
      if (
        stored?.version === 1 &&
        typeof stored.publicKeyPem === "string" &&
        typeof stored.privateKeyPem === "string"
      ) {
        const derivedId = deriveDeviceId(stored.publicKeyPem);
        const canonical: DeviceIdentity = {
          deviceId: derivedId,
          publicKeyPem: stored.publicKeyPem,
          privateKeyPem: stored.privateKeyPem,
        };
        if (stored.deviceId !== derivedId) {
          writeIdentityFile(filePath, {
            version: 1,
            deviceId: derivedId,
            publicKeyPem: stored.publicKeyPem,
            privateKeyPem: stored.privateKeyPem,
            createdAtMs: typeof stored.createdAtMs === "number" ? stored.createdAtMs : Date.now(),
          });
        }
        if (opts.publicIdentityPath) {
          writePublicIdentity(
            opts.publicIdentityPath,
            canonical,
            typeof stored.createdAtMs === "number" ? stored.createdAtMs : Date.now(),
          );
        }
        return canonical;
      }
    }
  } catch {
    // Corrupt or unreadable — regenerate.
  }

  const identity = generateIdentity();
  const stored: StoredIdentity = {
    version: 1,
    deviceId: identity.deviceId,
    publicKeyPem: identity.publicKeyPem,
    privateKeyPem: identity.privateKeyPem,
    createdAtMs: Date.now(),
  };
  writeIdentityFile(filePath, stored);
  if (opts.publicIdentityPath) {
    writePublicIdentity(opts.publicIdentityPath, identity, stored.createdAtMs);
  }
  return identity;
}
