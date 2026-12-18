import { connection } from "next/server";
import type { CursorKeyStatus } from "@/lib/domain/types";
import { currentSession } from "@/server/auth/session";
import { readyRoom } from "@/server/hub";

export const maxDuration = 60;

async function signedInPerson(request: Request): Promise<{ personId: string } | Response> {
  const session = await currentSession(request.headers.get("cookie"));
  if (!session) return Response.json({ error: "Sign in." }, { status: 401 });
  const room = await readyRoom();
  if (!room.snapshot().people.some((person) => person.id === session.personId)) {
    return Response.json({ error: "Sign in." }, { status: 401 });
  }
  return { personId: session.personId };
}

function statusBody(status: CursorKeyStatus): { state: CursorKeyStatus["state"]; detail: string | null } {
  return { state: status.state, detail: status.detail };
}

export async function GET(request: Request): Promise<Response> {
  await connection();
  const actor = await signedInPerson(request);
  if (actor instanceof Response) return actor;
  const room = await readyRoom();
  const status = await room.cursorKeyStatus(actor.personId);
  return Response.json(statusBody(status));
}

export async function POST(request: Request): Promise<Response> {
  await connection();
  const actor = await signedInPerson(request);
  if (actor instanceof Response) return actor;
  const body = (await request.json().catch(() => ({}))) as { apiKey?: unknown };
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  if (apiKey.length < 8 || apiKey.length > 200) {
    return Response.json({ error: "Paste a Cursor API key." }, { status: 400 });
  }
  const room = await readyRoom();
  const checked = await room.checkCursorKey(apiKey);
  if (!checked.ok) return Response.json({ error: checked.message }, { status: 400 });
  const saved = room.connectCursor(actor.personId, apiKey);
  if (!saved.ok) return Response.json({ error: saved.message }, { status: 400 });
  await room.flushed();
  const status = await room.loadAccountCursorKey(actor.personId);
  return Response.json({ ok: true, ...statusBody(status) });
}

export async function DELETE(request: Request): Promise<Response> {
  await connection();
  const actor = await signedInPerson(request);
  if (actor instanceof Response) return actor;
  const room = await readyRoom();
  const cleared = room.disconnectCursor(actor.personId);
  if (!cleared.ok) return Response.json({ error: cleared.message }, { status: 400 });
  await room.flushed();
  const status = await room.loadAccountCursorKey(actor.personId);
  return Response.json({ ok: true, ...statusBody(status) });
}
