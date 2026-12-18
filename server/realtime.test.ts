import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { WebSocket } from "ws";
import type { ServerMessage } from "../lib/domain/protocol.ts";
import type { Snapshot } from "../lib/domain/types.ts";
import { attachRealtime } from "./realtime.ts";
import { createRoom } from "./room.ts";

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

function openSocket(port: number) {
  return new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/realtime`);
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
  const lena = await openSocket(port);
  const sara = await openSocket(port);

  try {
    const lenaJoined = waitFor(lena, (snapshot) => snapshot.presence.some((person) => person.personId === "lena" && person.online));
    lena.send(JSON.stringify({ type: "join", personId: "lena" }));
    await lenaJoined;

    const saraJoined = waitFor(sara, (snapshot) => snapshot.presence.some((person) => person.personId === "sara" && person.online));
    sara.send(JSON.stringify({ type: "join", personId: "sara" }));
    await saraJoined;

    const title = "Check the bounce address";
    const seen = waitFor(sara, (snapshot) => snapshot.tasks.some((task) => task.title === title));
    lena.send(JSON.stringify({ type: "create_task", title }));
    const created = await seen;
    assert.equal(created.tasks.some((task) => task.title === title), true);

    const answered = waitFor(
      lena,
      (snapshot) => snapshot.questions.some((question) => question.id === "q-repair" && question.answer === "Write a reply draft"),
    );
    sara.send(JSON.stringify({ type: "answer", questionId: "q-repair", text: "Write a reply draft" }));
    const after = await answered;
    assert.equal(after.tasks.find((task) => task.id === "reply-drafts")?.status, "in_progress");
    assert.equal(after.presence.filter((person) => person.online).length, 2);
  } finally {
    lena.close();
    sara.close();
    await realtime.close();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
