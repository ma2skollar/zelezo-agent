import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import { bindRoomSocket } from "./socket.ts";
import type { Room } from "./room.ts";

const ROOM_PATHS = new Set(["/realtime", "/api/realtime"]);

export function attachRealtime(
  server: Server,
  room: Room,
  options?: { open?: (request: IncomingMessage) => Promise<{ personId: string } | null> },
) {
  const wss = new WebSocketServer({ noServer: true });

  const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = (request.url || "/").split("?")[0];
    if (!ROOM_PATHS.has(pathname)) return;
    wss.handleUpgrade(request, socket, head, (ws) => {
      const end = socket.end.bind(socket);
      // Next closes an upgrade when the URL is one of its routes. /api/realtime
      // is that route, so the later listener calls end() while the socket is
      // still open. A real close runs after `ws` has left OPEN.
      socket.end = ((...args: unknown[]) => {
        if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) return socket;
        return end(...(args as Parameters<typeof end>));
      }) as typeof socket.end;
      wss.emit("connection", ws, request);
    });
  };

  server.on("upgrade", onUpgrade);

  wss.on("connection", (ws, request: IncomingMessage) => {
    if (!options?.open) {
      bindRoomSocket(room, ws);
      return;
    }
    void options.open(request).then((auth) => {
      if (!auth || ws.readyState !== ws.OPEN) {
        ws.close();
        return;
      }
      bindRoomSocket(room, ws, {
        personId: auth.personId,
        beforeOpen: () => room.loadAccountCursorKey(auth.personId).then(() => undefined),
      });
    });
  });

  return {
    async close() {
      server.off("upgrade", onUpgrade);
      for (const client of wss.clients) client.close();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}
