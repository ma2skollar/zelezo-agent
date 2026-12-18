import { createSign, randomBytes, timingSafeEqual } from "node:crypto";

type Env = { [key: string]: string | undefined };
type FetchLike = typeof fetch;

export type GithubProfile = { id: string; login: string; name: string };

export function privateKeyPem(env: Env = process.env): string {
  return (env.GITHUB_APP_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
}

export function githubOAuth(env: Env = process.env): { clientId: string; clientSecret: string; privateKey: string; appId: string } {
  return {
    appId: env.GITHUB_APP_ID?.trim() ?? "",
    clientId: env.GITHUB_APP_CLIENT_ID?.trim() || env.GITHUB_CLIENT_ID?.trim() || "",
    clientSecret: env.GITHUB_APP_CLIENT_SECRET?.trim() || env.GITHUB_CLIENT_SECRET?.trim() || "",
    privateKey: privateKeyPem(env),
  };
}

export function githubReady(env: Env = process.env): boolean {
  const config = githubOAuth(env);
  if (!config.appId || !config.clientId || !config.clientSecret || !config.privateKey) return false;
  try {
    return Boolean(appJwt(env));
  } catch {
    return false;
  }
}

export function appJwt(env: Env = process.env, now = Math.floor(Date.now() / 1000)): string | null {
  const { appId, privateKey } = githubOAuth(env);
  if (!appId || !privateKey) return null;
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId })).toString("base64url");
  const sign = createSign("RSA-SHA256");
  sign.update(`${header}.${payload}`);
  sign.end();
  const signature = sign.sign(privateKey).toString("base64url");
  return `${header}.${payload}.${signature}`;
}

export function githubAuthorizeUrl(origin: string, state: string, env: Env = process.env): string {
  const { clientId } = githubOAuth(env);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/api/auth/github/callback`,
    state,
    allow_signup: "false",
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

export async function githubProfileFromCode(code: string, origin: string, fetchImpl: FetchLike = fetch, env: Env = process.env): Promise<GithubProfile> {
  const { clientId, clientSecret } = githubOAuth(env);
  if (!clientId || !clientSecret) throw new Error("GitHub sign-in is not configured.");
  const tokenResponse = await fetchImpl("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: `${origin}/api/auth/github/callback`,
    }),
  });
  const tokenJson = (await tokenResponse.json()) as { access_token?: string };
  const accessToken = tokenJson.access_token ?? "";
  if (!tokenResponse.ok || !accessToken) throw new Error("GitHub did not accept that sign-in.");
  const userResponse = await fetchImpl("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/vnd.github+json", "User-Agent": "zelezo" },
  });
  const user = (await userResponse.json()) as { id?: number; login?: string; name?: string | null };
  if (!userResponse.ok || !user.id || !user.login) throw new Error("GitHub did not return an account.");
  return { id: String(user.id), login: user.login, name: user.name || user.login };
}

export function newSecret(): string {
  return randomBytes(32).toString("hex");
}

export function sameSecret(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
