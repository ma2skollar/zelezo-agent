import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import test from "node:test";
import { WebSocket } from "ws";
import { upgradeWebSocket } from "@vercel/functions";
import { userId } from "../lib/domain/ids.ts";
import type { ServerMessage } from "../lib/domain/protocol.ts";
import type { Snapshot } from "../lib/domain/types.ts";
import { attachRealtime } from "./realtime.ts";
import { bindRoomSocket } from "./socket.ts";
import { createRoom } from "./room.ts";
import { createMemoryStore } from "./store.ts";

const REQUEST_CONTEXT = Symbol.for("@vercel/request-context");

function waitFor(socket: WebSocket, predicate: (room: Snapshot) => boolean) {
  return new Promise<Snapshot>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for the room")), 2000);
    const onMessage = (data: WebSocket.RawData) => {
      const message = JSON.parse(data.toString()) as ServerMessage;
      if (message.type === "snapshot" && predicate(message.room)) {
        clearTimeout(timer);
        socket.off("message", onMessage);
        resolve(message.room);
      }
    };
    socket.on("message", onMessage);
  });
}

function openSocket(port: number, path: string) {
  return new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    socket.once("open", () => resolve(socket));
    socket.once("error", reject);
  });
}

test("two laptops see the same task and the same answer", async () => {
  const room = createRoom({ autostart: false, env: {} });
  const server = createServer();
  const realtime = attachRealtime(server, room);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const lena = await openSocket(port, "/api/realtime");
  const sara = await openSocket(port, "/realtime");

  try {
    const lenaJoined = waitFor(lena, (snapshot) => snapshot.presence.some((person) => person.personId === userId.lena && person.online));
    lena.send(JSON.stringify({ type: "join", personId: userId.lena }));
    await lenaJoined;

    const saraJoined = waitFor(sara, (snapshot) => snapshot.presence.some((person) => person.personId === userId.sara && person.online));
    sara.send(JSON.stringify({ type: "join", personId: userId.sara }));
    await saraJoined;

    const title = "Check the bounce address";
    const seen = waitFor(sara, (snapshot) => snapshot.tasks.some((task) => task.title === title));
    lena.send(JSON.stringify({ type: "create_task", title }));
    const created = await seen;
    assert.equal(created.tasks.some((task) => task.title === title), true);
    assert.equal(created.agents.length, 0);
    assert.equal(created.presence.filter((person) => person.online).length, 2);
  } finally {
    lena.close();
    sara.close();
    await realtime.close();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

test("Next closing a matched upgrade does not drop the room", async () => {
  const room = createRoom({ autostart: false, env: {} });
  const server = createServer();
  const realtime = attachRealtime(server, room);
  server.on("upgrade", (request, socket) => {
    if ((request.url || "/").split("?")[0] !== "/api/realtime") return;
    socket.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const sara = await openSocket(port, "/api/realtime");

  try {
    const joined = waitFor(sara, (snapshot) => snapshot.presence.some((person) => person.personId === userId.sara && person.online));
    sara.send(JSON.stringify({ type: "join", personId: userId.sara }));
    await joined;
    assert.equal(sara.readyState, WebSocket.OPEN);
  } finally {
    sara.close();
    await realtime.close();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

test("the Vercel upgrade hands the same room protocol to the browser", async () => {
  const room = createRoom({ autostart: false, env: {} });
  const server = createServer();
  const previous = (globalThis as Record<symbol, unknown>)[REQUEST_CONTEXT];
  server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    (globalThis as Record<symbol, unknown>)[REQUEST_CONTEXT] = {
      get: () => ({ upgradeWebSocket: () => ({ req: request, socket, head }) }),
    };
    void upgradeWebSocket((ws) => {
      bindRoomSocket(room, ws);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const sara = await openSocket(port, "/api/realtime");

  try {
    const joined = waitFor(sara, (snapshot) => snapshot.presence.some((person) => person.personId === userId.sara && person.online));
    sara.send(JSON.stringify({ type: "join", personId: userId.sara }));
    const after = await joined;
    assert.equal(after.agents.length, 0);
    assert.equal(after.presence.some((person) => person.personId === userId.sara && person.online), true);
  } finally {
    sara.close();
    if (previous === undefined) delete (globalThis as Record<symbol, unknown>)[REQUEST_CONTEXT];
    else (globalThis as Record<symbol, unknown>)[REQUEST_CONTEXT] = previous;
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});

test("opening the room loads that account's Cursor key from the store", async () => {
  const store = createMemoryStore();
  const secret = "test-secret-key-32bytes-minimum";
  const writer = createRoom({ autostart: false, env: {}, cursorClient: null, store, secret, cursorPollMs: 60_000 });
  assert.equal(writer.connectCursor(userId.sara, "sara-socket-key").ok, true);
  await writer.flushed();
  const room = createRoom({ autostart: false, env: {}, cursorClient: null, store, secret, cursorPollMs: 60_000 });
  assert.equal(room.snapshot().liveAgents.length, 0);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes("/v1/agents?") && !String(input).includes("/runs/")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "bc-socket-1",
              name: "Socket agent",
              status: "ACTIVE",
              url: "https://cursor.com/agents/bc-socket-1",
              createdAt: "2026-12-18T12:00:00.000Z",
              updatedAt: "2026-12-18T12:05:00.000Z",
              latestRunId: null,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const server = createServer();
  const realtime = attachRealtime(server, room, { open: async () => ({ personId: userId.sara }) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const sara = new WebSocket(`ws://127.0.0.1:${port}/api/realtime`);
  const loadedPromise = waitFor(sara, (snapshot) => snapshot.liveAgents.some((agent) => agent.id === "bc-socket-1"));
  await new Promise<void>((resolve, reject) => {
    sara.once("open", () => resolve());
    sara.once("error", reject);
  });
  try {
    const loaded = await loadedPromise;
    assert.equal(loaded.liveAgents.some((agent) => agent.id === "bc-socket-1" && agent.ownerId === userId.sara), true);
    assert.equal(loaded.cursorSync.keys.find((item) => item.personId === userId.sara)?.state, "healthy");
    assert.equal(loaded.cursorSync.connectedPersonIds.includes(userId.sara), true);
  } finally {
    globalThis.fetch = originalFetch;
    sara.close();
    await realtime.close();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
