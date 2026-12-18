import { connection } from "next/server";
import { providerById } from "@/lib/domain/providers";
import { currentSession } from "@/server/auth/session";
import { readyRoom } from "@/server/hub";

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  await connection();
  const session = await currentSession(request.headers.get("cookie"));
  if (!session) return Response.json({ error: "Sign in." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { apiKey?: unknown };
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  if (!apiKey) return Response.json({ error: "Paste a Grok API key." }, { status: 400 });
  const provider = providerById("xai");
  const room = await readyRoom();
  if (!room.snapshot().people.some((person) => person.id === session.personId)) {
    return Response.json({ error: "Sign in." }, { status: 401 });
  }
  for (const credential of room.snapshot().credentials) {
    if (credential.provider === "xai" && credential.ownerPersonId === session.personId) {
      room.revokeCredential(session.personId, credential.id);
    }
  }
  const saved = room.saveCredential(session.personId, {
    provider: "xai",
    apiKey,
    defaultModel: provider?.defaultModel ?? "grok-4.7",
    label: "Grok",
  });
  if (!saved.ok) return Response.json({ error: saved.message }, { status: 400 });
  return Response.json({ ok: true });
}
