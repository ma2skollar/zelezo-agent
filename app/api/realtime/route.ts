import { upgradeWebSocket } from "@vercel/functions";
import { connection } from "next/server";
import { beforeRoomCommand, readyRoom } from "@/server/hub";
import { bindRoomSocket } from "@/server/socket";

export const maxDuration = 300;

export async function GET() {
  await connection();
  const room = await readyRoom();
  return upgradeWebSocket((socket) => {
    bindRoomSocket(room, socket, {
      beforeOpen: beforeRoomCommand,
      beforeCommand: beforeRoomCommand,
    });
  });
}
