import assert from "node:assert/strict";
import test from "node:test";
import { userId } from "../lib/domain/ids.ts";
import { createRoom } from "./room.ts";
import { attachBoardShare, memoryShare, shareConfig } from "./share.ts";

test("share config reads the Upstash or KV rest pair", () => {
  assert.equal(shareConfig({}), null);
  assert.equal(shareConfig({ UPSTASH_REDIS_REST_URL: "https://example.upstash.io" }), null);
  assert.deepEqual(
    shareConfig({
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io/",
      UPSTASH_REDIS_REST_TOKEN: "token",
    }),
    { url: "https://example.upstash.io", token: "token" },
  );
  assert.equal(
    shareConfig({ KV_REST_API_URL: "https://kv.example", KV_REST_API_TOKEN: "kv" })?.url,
    "https://kv.example",
  );
});

test("a task written on one room appears on the other", async () => {
  const client = memoryShare();
  const lena = createRoom({ autostart: false, env: {} });
  const tom = createRoom({ autostart: false, env: {} });
  const left = attachBoardShare(lena, client);
  const right = attachBoardShare(tom, client);

  try {
    await left.ready();
    await right.ready();
    assert.equal(lena.handle("socket-lena", { type: "join", personId: userId.lena }).ok, true);
    assert.equal(lena.handle("socket-lena", { type: "create_task", title: "Check the bounce address" }).ok, true);
    await left.flushed();
    await right.pull();
    assert.equal(tom.state.tasks.some((task) => task.title === "Check the bounce address"), true);
  } finally {
    left.close();
    right.close();
  }
});
