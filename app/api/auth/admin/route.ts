import { connection } from "next/server";
import { directory } from "@/server/auth/directory";
import { cookieHeader, secureRequest, SESSION_COOKIE } from "@/server/auth/cookies";
import { adminMatches } from "@/server/auth/password";
import { platformAdmin } from "@/server/auth/people";
import { readyRoom } from "@/server/hub";

export const maxDuration = 60;

function json(status: number, body: unknown, cookie?: string): Response {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export async function POST(request: Request): Promise<Response> {
  await connection();
  const body = (await request.json().catch(() => ({}))) as { username?: unknown; password?: unknown };
  const username = typeof body.username === "string" ? body.username : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!adminMatches(username, password)) return json(401, { error: "Those credentials are not valid." });
  const room = await readyRoom();
  const person = platformAdmin(room.snapshot().project.id);
  room.ensurePerson(person);
  await room.loadAccountCursorKey(person.id);
  const session = await (await directory()).createSession({ kind: "admin", personId: person.id, githubLogin: null });
  return json(200, { ok: true }, cookieHeader(SESSION_COOKIE, session.id, 60 * 60 * 24 * 14, secureRequest(request)));
}
