import assert from "node:assert/strict";
import test from "node:test";
import type { Turn } from "../lib/domain/types.ts";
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

test("a short log page does not drop older LLM turns", async () => {
  const store = createMemoryStore();
  const total = 15;
  for (let index = 0; index < total; index += 1) {
    const turn: Omit<Turn, "id" | "seq"> = {
      sessionId: "session-1",
      projectId: "lindenhof",
      taskId: "sort-mail",
      personId: "tom",
      role: index % 2 === 0 ? "user" : "assistant",
      content: `turn ${index}`,
      toolName: null,
      toolCallId: null,
      toolArgs: null,
      toolResult: null,
      model: "grok-4.7",
      inputTokens: null,
      outputTokens: null,
      createdAt: new Date(Date.UTC(2026, 11, 18, 10, 0, index)).toISOString(),
    };
    await store.appendTurn(turn);
  }

  const page = await store.listTurns({ taskId: "sort-mail", limit: 10 });
  assert.equal(page.turns.length, 10);
  assert.equal(page.turns[0]?.content, "turn 5");
  assert.equal(page.turns.at(-1)?.content, "turn 14");
  assert.ok(page.nextCursor);

  const stored = await store.listTurns({ taskId: "sort-mail", limit: 500 });
  assert.equal(stored.turns.length, total);
  assert.equal(stored.turns[0]?.content, "turn 0");
  assert.equal(stored.nextCursor, null);
});
