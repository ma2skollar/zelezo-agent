import { connection } from "next/server";
import { clearCookie, readCookie, requestOrigin, secureRequest, SESSION_COOKIE } from "@/server/auth/cookies";
import { directory } from "@/server/auth/directory";

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  await connection();
  const id = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (id) await (await directory()).deleteSession(id);
  const headers = new Headers({ location: `${requestOrigin(request)}/login` });
  headers.append("set-cookie", clearCookie(SESSION_COOKIE, secureRequest(request)));
  return new Response(null, { status: 303, headers });
}
