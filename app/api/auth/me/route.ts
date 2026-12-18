import { connection } from "next/server";
import { currentSession } from "@/server/auth/session";
import { readyRoom } from "@/server/hub";

export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  await connection();
  const session = await currentSession(request.headers.get("cookie"));
  if (!session) return Response.json({ error: "Sign in." }, { status: 401 });
  const room = await readyRoom();
  const person = room.snapshot().people.find((item) => item.id === session.personId);
  if (!person) return Response.json({ error: "Sign in." }, { status: 401 });
  const grokLinked = room.snapshot().credentials.some((item) => item.provider === "xai" && item.ownerPersonId === person.id);
  return Response.json({
    kind: session.kind,
    githubLogin: session.githubLogin,
    grokLinked,
    person: { id: person.id, name: person.name, role: person.role },
  });
}
