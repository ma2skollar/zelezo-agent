import { connection } from "next/server";
import {
  clearCookie,
  cookieHeader,
  OAUTH_COOKIE,
  readCookie,
  requestOrigin,
  secureRequest,
  SESSION_COOKIE,
} from "@/server/auth/cookies";
import { directory } from "@/server/auth/directory";
import { githubProfileFromCode, sameSecret } from "@/server/auth/github";
import { projectMember } from "@/server/auth/people";
import { readyRoom } from "@/server/hub";

export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  await connection();
  const origin = requestOrigin(request);
  const url = new URL(request.url);
  const fail = (error: string) => {
    const headers = new Headers({ location: `${origin}/login?error=${error}` });
    headers.append("set-cookie", clearCookie(OAUTH_COOKIE, secureRequest(request)));
    return new Response(null, { status: 303, headers });
  };
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return fail("github");
  const store = await directory();
  const pendingId = readCookie(request.headers.get("cookie"), OAUTH_COOKIE);
  const pending = pendingId ? await store.pending(pendingId) : null;
  if (!pending || !sameSecret(pending.state, state)) return fail("state");
  await store.deletePending(pending.id);
  let profile;
  try {
    profile = await githubProfileFromCode(code, origin);
  } catch {
    return fail("github");
  }
  const mapped = await store.userByLogin(profile.login);
  if (!mapped) return fail("not_invited");
  const room = await readyRoom();
  const person = projectMember(mapped.personId, mapped.name || profile.name, mapped.role, room.snapshot().project.id);
  room.ensurePerson(person);
  await room.loadAccountCursorKey(person.id);
  const session = await store.createSession({ kind: "user", personId: person.id, githubLogin: mapped.githubLogin });
  const secure = secureRequest(request);
  const headers = new Headers({ location: `${origin}/project` });
  headers.append("set-cookie", clearCookie(OAUTH_COOKIE, secure));
  headers.append("set-cookie", cookieHeader(SESSION_COOKIE, session.id, 60 * 60 * 24 * 14, secure));
  return new Response(null, { status: 303, headers });
}
