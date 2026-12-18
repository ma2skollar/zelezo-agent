import { upgradeWebSocket } from "@vercel/functions";
import { connection } from "next/server";
import { currentSession } from "@/server/auth/session";
import { beforeRoomCommand, readyRoom } from "@/server/hub";
import { bindRoomSocket } from "@/server/socket";

export const maxDuration = 300;

export async function GET(request: Request) {
  await connection();
  const session = await currentSession(request.headers.get("cookie"));
  const room = await readyRoom();
  if (!session || !room.snapshot().people.some((person) => person.id === session.personId)) {
    return new Response("Sign in.", { status: 401 });
  }
  const personId = session.personId;
  return upgradeWebSocket((socket) => {
    bindRoomSocket(room, socket, {
      personId,
      beforeOpen: async () => {
        await beforeRoomCommand();
        await room.loadAccountCursorKey(personId);
      },
    });
  });
}
