import { createHash, timingSafeEqual } from "node:crypto";

type Env = { [key: string]: string | undefined };

export function adminCredentials(env: Env = process.env): { username: string; password: string } {
  return {
    username: env.ADMIN_USERNAME?.trim() || "admin",
    password: env.ADMIN_PASSWORD ?? "admin",
  };
}

function same(left: string, right: string): boolean {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}

export function adminMatches(username: string, password: string, env: Env = process.env): boolean {
  const expected = adminCredentials(env);
  return same(username, expected.username) && same(password, expected.password);
}
