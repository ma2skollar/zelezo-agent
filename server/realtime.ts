import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { randomUUID } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { clientMessageSchema, type ServerMessage } from "../lib/domain/protocol.ts";
import type { Room } from "./room.ts";

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

export function attachRealtime(server: Server, room: Room) {
  const wss = new WebSocketServer({ noServer: true });
  const sockets = new Map<WebSocket, string>();

  const unsubscribe = room.subscribe((snapshot) => {
    const message = JSON.stringify({ type: "snapshot", room: snapshot } satisfies ServerMessage);
    for (const client of wss.clients) {
      if (client.readyState === client.OPEN) client.send(message);
    }
  });

  const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = (request.url || "/").split("?")[0];
    if (pathname !== "/realtime") return;
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  };

  server.on("upgrade", onUpgrade);

  wss.on("connection", (ws) => {
    const socketId = randomUUID();
    sockets.set(ws, socketId);
    send(ws, { type: "snapshot", room: room.snapshot() });

    ws.on("message", (data) => {
      const raw = data.toString();
      if (raw.length > 20_000) {
        send(ws, { type: "error", message: "That message is too long." });
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        send(ws, { type: "error", message: "Unreadable message." });
        return;
      }
      const message = clientMessageSchema.safeParse(parsed);
      if (!message.success) {
        send(ws, { type: "error", message: "Unreadable message." });
        return;
      }
      const result = room.handle(socketId, message.data);
      if (!result.ok) send(ws, { type: "error", message: result.message });
    });

    ws.on("close", () => {
      sockets.delete(ws);
      room.leave(socketId);
    });
  });

  return {
    async close() {
      unsubscribe();
      server.off("upgrade", onUpgrade);
      for (const client of wss.clients) client.close();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}
