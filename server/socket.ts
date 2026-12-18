import { randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import { clientMessageSchema, type ServerMessage } from "../lib/domain/protocol.ts";
import type { Room } from "./room.ts";

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function onMessage(
  room: Room,
  socket: WebSocket,
  socketId: string,
  data: WebSocket.RawData,
  beforeCommand?: () => Promise<void>,
): void {
  void onMessageAsync(room, socket, socketId, data, beforeCommand);
}

async function onMessageAsync(
  room: Room,
  socket: WebSocket,
  socketId: string,
  data: WebSocket.RawData,
  beforeCommand?: () => Promise<void>,
): Promise<void> {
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
  try {
    if (beforeCommand) await beforeCommand();
  } catch (error) {
    console.error("Room sync failed.", error instanceof Error ? error.message : "unknown");
  }
  const result = await room.handle(socketId, message.data);
  if (!result.ok) send(socket, { type: "error", message: result.message });
}

export function bindRoomSocket(
  room: Room,
  socket: WebSocket,
  options?: { beforeOpen?: () => Promise<void>; beforeCommand?: () => Promise<void> },
): void {
  const socketId = randomUUID();
  const beforeCommand = options?.beforeCommand ?? options?.beforeOpen;
  const unsubscribe = room.subscribe((snapshot) => {
    send(socket, { type: "snapshot", room: snapshot });
  });
  socket.on("close", () => {
    unsubscribe();
    room.leave(socketId);
  });

  if (!options?.beforeOpen) {
    socket.on("message", (data) => onMessage(room, socket, socketId, data, beforeCommand));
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
    onMessage(room, socket, socketId, data, beforeCommand);
  });

  void (async () => {
    try {
      await options.beforeOpen?.();
    } catch (error) {
      console.error("Room sync failed.", error instanceof Error ? error.message : "unknown");
    }
    if (socket.readyState !== socket.OPEN) return;
    open = true;
    send(socket, { type: "snapshot", room: room.snapshot() });
    for (const data of queued) onMessage(room, socket, socketId, data, beforeCommand);
  })();
}
