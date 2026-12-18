import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { memoryAuthStore } from "./directory.ts";
import { githubAuthorizeUrl, githubReady, privateKeyPem } from "./github.ts";
import { adminMatches } from "./password.ts";
import { requestOrigin } from "./cookies.ts";

test("the default platform admin is admin / admin", () => {
  assert.equal(adminMatches("admin", "admin", {}), true);
  assert.equal(adminMatches("admin", "wrong", {}), false);
  assert.equal(adminMatches("root", "secret", { ADMIN_USERNAME: "root", ADMIN_PASSWORD: "secret" }), true);
});

test("GitHub redirects use the request host, not the listen address", () => {
  const local = new Request("http://0.0.0.0:3000/api/auth/github/start", { headers: { host: "localhost:3000" } });
  assert.equal(requestOrigin(local), "http://localhost:3000");
  const hosted = new Request("http://0.0.0.0:3000/login", {
    headers: { host: "zelezo-agent.vercel.app", "x-forwarded-proto": "https" },
  });
  assert.equal(requestOrigin(hosted), "https://zelezo-agent.vercel.app");
  const url = new URL(githubAuthorizeUrl("https://zelezo-agent.vercel.app", "state", { GITHUB_APP_CLIENT_ID: "cid" }));
  assert.equal(url.searchParams.get("redirect_uri"), "https://zelezo-agent.vercel.app/api/auth/github/callback");
});

test("a PEM stored with escaped newlines can sign the GitHub App JWT", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
  const env = {
    GITHUB_APP_ID: "123",
    GITHUB_APP_CLIENT_ID: "cid",
    GITHUB_APP_CLIENT_SECRET: "secret",
    GITHUB_APP_PRIVATE_KEY: pem.replace(/\n/g, "\\n"),
  };
  assert.match(privateKeyPem(env), /BEGIN RSA PRIVATE KEY/);
  assert.equal(githubReady(env), true);
  assert.equal(githubReady({}), false);
});

test("directory lookup is case-insensitive", async () => {
  const store = memoryAuthStore();
  await store.saveUser({ githubLogin: "Ma2Skollar", name: "Matus", role: "developer", personId: "ma2skollar" });
  const user = await store.userByLogin("@ma2skollar");
  assert.equal(user?.role, "developer");
  assert.equal(user?.personId, "ma2skollar");
});
