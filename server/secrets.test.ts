import assert from "node:assert/strict";
import test from "node:test";
import { hashToken, mintRawToken, openSecret, sealSecret } from "./secrets.ts";

test("a sealed key opens back to the same secret", () => {
  const secret = "test-secret-key-32bytes-minimum";
  const sealed = sealSecret("sk-live-demo", secret);
  assert.equal(openSecret(sealed, secret), "sk-live-demo");
  assert.notEqual(sealed.encryptedApiKey, "sk-live-demo");
});

test("token hashes do not keep the raw token", () => {
  const raw = mintRawToken();
  assert.match(raw, /^zl_live_/);
  assert.notEqual(hashToken(raw), raw);
  assert.equal(hashToken(raw), hashToken(raw));
});
