import { connection } from "next/server";
import { currentSession } from "@/server/auth/session";
import { readyRoom } from "@/server/hub";

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  await connection();
  const session = await currentSession(request.headers.get("cookie"));
  if (!session) return Response.json({ error: "Sign in." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { apiKey?: unknown };
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  if (apiKey.length < 8 || apiKey.length > 200) {
    return Response.json({ error: "Paste a Cursor API key." }, { status: 400 });
  }
  const room = await readyRoom();
  if (!room.snapshot().people.some((person) => person.id === session.personId)) {
    return Response.json({ error: "Sign in." }, { status: 401 });
  }
  const saved = room.connectCursor(session.personId, apiKey);
  if (!saved.ok) return Response.json({ error: saved.message }, { status: 400 });
  return Response.json({ ok: true });
}

export async function DELETE(request: Request): Promise<Response> {
  await connection();
  const session = await currentSession(request.headers.get("cookie"));
  if (!session) return Response.json({ error: "Sign in." }, { status: 401 });
  const room = await readyRoom();
  if (!room.snapshot().people.some((person) => person.id === session.personId)) {
    return Response.json({ error: "Sign in." }, { status: 401 });
  }
  const cleared = room.disconnectCursor(session.personId);
  if (!cleared.ok) return Response.json({ error: cleared.message }, { status: 400 });
  return Response.json({ ok: true });
}
