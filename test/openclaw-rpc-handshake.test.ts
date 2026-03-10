import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { OpenClawClient } from "../src/openclaw/client.js";
import { loadOrCreateIdentity } from "../src/openclaw/device-identity.js";

function makeTempDir(): string {
  const dir = join(tmpdir(), `openclaw-rpc-${randomUUID()}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

async function withServer(
  run: (server: WebSocketServer, port: number) => Promise<void>,
): Promise<void> {
  const server = new WebSocketServer({ port: 0 });
  await new Promise<void>((resolve) => {
    server.once("listening", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Failed to resolve ws server port");
  }
  try {
    await run(server, address.port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("openclaw rpc handshake", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });

  it("sends nonce in device payload when challenge is received", async () => {
    const tempDir = makeTempDir();
    tempDirs.push(tempDir);
    const identity = loadOrCreateIdentity(join(tempDir, "identity.json"));
    const challengeNonce = randomUUID();
    let sawNonce = false;

    await withServer(async (server, port) => {
      server.on("connection", (socket) => {
        socket.send(
          JSON.stringify({
            type: "event",
            event: "connect.challenge",
            payload: { nonce: challengeNonce, ts: Date.now() },
          }),
        );

        socket.on("message", (raw) => {
          const frame = JSON.parse(raw.toString()) as {
            id?: string;
            method?: string;
            params?: { device?: { nonce?: string } };
          };
          if (frame.method === "connect") {
            if (frame.params?.device?.nonce === challengeNonce) {
              sawNonce = true;
            }
            socket.send(JSON.stringify({ type: "res", id: frame.id, ok: true, payload: {} }));
            return;
          }
          socket.send(
            JSON.stringify({
              type: "res",
              id: frame.id,
              ok: true,
              payload: { hash: "h", config: {} },
            }),
          );
        });
      });

      const client = new OpenClawClient({
        gatewayUrl: `http://127.0.0.1:${port}`,
        gatewayWsUrl: `ws://127.0.0.1:${port}`,
        gatewayToken: "tok",
        telegramWebhookInternalUrl: "http://127.0.0.1:1",
        slackWebhookInternalUrl: "http://127.0.0.1:1",
        deviceIdentity: identity,
      });

      const rpc = (
        client as unknown as { rpcRequest: (method: string, params: unknown) => Promise<unknown> }
      ).rpcRequest.bind(client);
      await rpc("config.get", {});
    });

    expect(sawNonce).toBe(true);
  });

  it("connects without challenge when device identity is disabled", async () => {
    let sawConnect = false;
    let sawDevice = true;

    await withServer(async (server, port) => {
      server.on("connection", (socket) => {
        socket.on("message", (raw) => {
          const frame = JSON.parse(raw.toString()) as {
            id?: string;
            method?: string;
            params?: { device?: unknown };
          };
          if (frame.method === "connect") {
            sawConnect = true;
            sawDevice = Boolean(frame.params?.device);
            socket.send(JSON.stringify({ type: "res", id: frame.id, ok: true, payload: {} }));
            return;
          }
          socket.send(
            JSON.stringify({
              type: "res",
              id: frame.id,
              ok: true,
              payload: { hash: "h", config: {} },
            }),
          );
        });
      });

      const client = new OpenClawClient({
        gatewayUrl: `http://127.0.0.1:${port}`,
        gatewayWsUrl: `ws://127.0.0.1:${port}`,
        gatewayToken: "tok",
        telegramWebhookInternalUrl: "http://127.0.0.1:1",
        slackWebhookInternalUrl: "http://127.0.0.1:1",
      });

      const rpc = (
        client as unknown as { rpcRequest: (method: string, params: unknown) => Promise<unknown> }
      ).rpcRequest.bind(client);
      await rpc("config.get", {});
    });

    expect(sawConnect).toBe(true);
    expect(sawDevice).toBe(false);
  });
});
