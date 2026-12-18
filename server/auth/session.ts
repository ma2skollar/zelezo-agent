import { directory, type SessionRecord } from "./directory.ts";
import { readCookie, SESSION_COOKIE } from "./cookies.ts";

export async function currentSession(cookieHeader: string | null): Promise<SessionRecord | null> {
  const id = readCookie(cookieHeader, SESSION_COOKIE);
  if (!id) return null;
  return (await directory()).session(id);
}

export async function sessionById(id: string | undefined | null): Promise<SessionRecord | null> {
  if (!id) return null;
  return (await directory()).session(id);
}
