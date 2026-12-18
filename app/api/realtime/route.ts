import { upgradeWebSocket } from "@vercel/functions";
import { connection } from "next/server";
import { beforeRoomCommand, getRoom } from "@/server/hub";
import { bindRoomSocket } from "@/server/socket";

export const maxDuration = 300;

export async function GET() {
  await connection();
  return upgradeWebSocket((socket) => {
    bindRoomSocket(getRoom(), socket, { beforeOpen: beforeRoomCommand });
  });
}
