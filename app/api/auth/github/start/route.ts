import { connection } from "next/server";
import { cookieHeader, OAUTH_COOKIE, requestOrigin, secureRequest } from "@/server/auth/cookies";
import { directory } from "@/server/auth/directory";
import { githubAuthorizeUrl, githubReady, newSecret } from "@/server/auth/github";

export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  await connection();
  const origin = requestOrigin(request);
  if (!githubReady()) {
    return Response.redirect(`${origin}/login?error=github_config`, 303);
  }
  const id = newSecret();
  const state = newSecret();
  await (await directory()).savePending({ id, state, expiresAt: Date.now() + 10 * 60 * 1000 });
  const headers = new Headers({ location: githubAuthorizeUrl(origin, state) });
  headers.append("set-cookie", cookieHeader(OAUTH_COOKIE, id, 600, secureRequest(request)));
  return new Response(null, { status: 303, headers });
}
