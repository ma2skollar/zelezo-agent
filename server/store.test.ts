import assert from "node:assert/strict";
import test from "node:test";
import { bootRoom } from "./boot.ts";
import { createMemoryStore } from "./store.ts";

test("a second boot replays tasks, turns, and credentials from the store", async () => {
  const store = createMemoryStore();
  const secret = "test-secret-key-32bytes-minimum";
  const first = await bootRoom({ ZELEZO_SECRET_KEY: secret }, { store, secret, autostart: false });
  await first.handle("lena-laptop", { type: "join", personId: "lena" });
  const saved = first.saveCredential("lena", {
    provider: "openai",
    apiKey: "sk-test",
    defaultModel: "gpt-4.1-mini",
    label: "Desk",
  });
  assert.equal(saved.ok, true);
  const created = await first.handle("lena-laptop", { type: "create_task", title: "Check the bounce address" });
  assert.equal(created.ok, true);
  const task = first.snapshot().tasks.find((item) => item.title === "Check the bounce address");
  assert.ok(task);
  const assigned = await first.handle("lena-laptop", {
    type: "assign",
    taskId: task.id,
    assigneeId: "tom",
    assigneeIds: ["tom", "sara"],
    agentId: null,
  });
  assert.equal(assigned.ok, true);
  const ingested = await first.recordIngest({
    personId: "tom",
    taskId: task.id,
    provider: "openai",
    model: "gpt-4.1-mini",
    turns: [
      { role: "user", content: "Sort the bounce mail." },
      { role: "assistant", content: "Filed three bounce threads." },
    ],
  });
  assert.equal(ingested.ok, true);
  await first.flushed();

  const second = await bootRoom({ ZELEZO_SECRET_KEY: secret }, { store, secret, autostart: false });
  const replayed = second.snapshot().tasks.find((item) => item.id === task.id);
  assert.equal(replayed?.assigneeId, "tom");
  assert.deepEqual(replayed?.assigneeIds, ["tom", "sara"]);
  assert.equal(second.snapshot().credentials[0]?.label, "Desk");
  assert.equal(second.openCredential(second.snapshot().credentials[0]!.id), "sk-test");
  const turns = await second.listTurns({ taskId: task.id });
  assert.equal(turns.turns.some((turn) => turn.content === "Filed three bounce threads."), true);
  const revoked = second.revokeToken("lena", second.mintToken("tom", "Laptop", ["read"]).id);
  assert.equal(revoked.ok, true);
  const tasks = await store.loadTasks();
  assert.equal(tasks.some((item) => item.id === task.id), true);
});
