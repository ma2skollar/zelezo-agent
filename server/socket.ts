import { randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import { clientMessageSchema, type ServerMessage } from "../lib/domain/protocol.ts";
import type { Snapshot } from "../lib/domain/types.ts";
import { viewFor } from "../lib/domain/view.ts";
import type { Room } from "./room.ts";

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function visible(room: Room, personId: string | null): Snapshot {
  const snapshot = room.snapshot();
  return personId ? viewFor(snapshot, personId) : snapshot;
}

function onMessage(room: Room, socket: WebSocket, socketId: string, data: WebSocket.RawData, personId: string | null): void {
  const raw = data.toString();
  if (raw.length > 20_000) {
    send(socket, { type: "error", message: "That message is too long." });
    return;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    send(socket, { type: "error", message: "Unreadable message." });
    return;
  }
  const message = clientMessageSchema.safeParse(parsed);
  if (!message.success) {
    send(socket, { type: "error", message: "Unreadable message." });
    return;
  }
  if (personId && message.data.type === "join" && message.data.personId !== personId) {
    send(socket, { type: "error", message: "This connection is already signed in." });
    return;
  }
  void Promise.resolve(room.handle(socketId, message.data)).then((result) => {
    if (!result.ok) send(socket, { type: "error", message: result.message });
  });
}

export function bindRoomSocket(
  room: Room,
  socket: WebSocket,
  options?: { beforeOpen?: () => Promise<void>; personId?: string | null },
): void {
  const socketId = randomUUID();
  const personId = options?.personId ?? null;
  const unsubscribe = room.subscribe((snapshot) => {
    send(socket, { type: "snapshot", room: personId ? viewFor(snapshot, personId) : snapshot });
  });
  socket.on("close", () => {
    unsubscribe();
    room.leave(socketId);
  });

  if (!options?.beforeOpen && !personId) {
    socket.on("message", (data) => onMessage(room, socket, socketId, data, null));
    send(socket, { type: "snapshot", room: room.snapshot() });
    return;
  }

  let open = false;
  const queued: WebSocket.RawData[] = [];
  socket.on("message", (data) => {
    if (!open) {
      queued.push(data);
      return;
    }
    onMessage(room, socket, socketId, data, personId);
  });

  void (async () => {
    try {
      await options?.beforeOpen?.();
      if (personId) {
        const joined = await Promise.resolve(room.handle(socketId, { type: "join", personId }));
        if (!joined.ok) {
          send(socket, { type: "error", message: joined.message });
          socket.close();
          return;
        }
      }
    } catch (error) {
      console.error("Room sync failed.", error instanceof Error ? error.message : "unknown");
    }
    if (socket.readyState !== socket.OPEN) return;
    open = true;
    send(socket, { type: "snapshot", room: visible(room, personId) });
    for (const data of queued) onMessage(room, socket, socketId, data, personId);
  })();
}
