import { connection } from "next/server";
import { directory } from "@/server/auth/directory";
import { githubLogin, isRole, projectMember } from "@/server/auth/people";
import { currentSession } from "@/server/auth/session";
import { readyRoom } from "@/server/hub";

export const maxDuration = 60;

function json(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

async function requireAdmin(request: Request) {
  const session = await currentSession(request.headers.get("cookie"));
  if (!session || session.kind !== "admin") return null;
  return session;
}

export async function GET(request: Request): Promise<Response> {
  await connection();
  if (!(await requireAdmin(request))) return json(401, { error: "Sign in as the platform admin." });
  return json(200, { users: await (await directory()).users() });
}

export async function POST(request: Request): Promise<Response> {
  await connection();
  if (!(await requireAdmin(request))) return json(401, { error: "Sign in as the platform admin." });
  const body = (await request.json().catch(() => ({}))) as { githubLogin?: unknown; role?: unknown; name?: unknown };
  const rawLogin = typeof body.githubLogin === "string" ? body.githubLogin : "";
  const login = githubLogin(rawLogin);
  const role = typeof body.role === "string" && isRole(body.role) ? body.role : null;
  if (rawLogin.trim().replace(/^@/, "").toLowerCase() === "admin") return json(400, { error: "That username is reserved." });
  if (!login || !role) return json(400, { error: "Enter a GitHub username and a role." });
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : login;
  const store = await directory();
  const existing = await store.userByLogin(login);
  const personId = existing?.personId ?? crypto.randomUUID();
  const room = await readyRoom();
  const person = projectMember(personId, name, role, room.snapshot().project.id);
  await store.saveUser({ githubLogin: login, name: person.name, role, personId: person.id });
  room.ensurePerson(person);
  return json(200, { ok: true });
}

export async function DELETE(request: Request): Promise<Response> {
  await connection();
  if (!(await requireAdmin(request))) return json(401, { error: "Sign in as the platform admin." });
  const login = githubLogin(new URL(request.url).searchParams.get("login") ?? "");
  if (!login) return json(400, { error: "Enter a GitHub username." });
  const store = await directory();
  const mapped = await store.userByLogin(login);
  if (!mapped) return json(404, { error: "That GitHub user is not on this project." });
  const room = await readyRoom();
  const removed = room.removePerson(mapped.personId);
  if (!removed.ok) return json(400, { error: removed.message });
  await store.deleteUser(login);
  return json(200, { ok: true });
}
