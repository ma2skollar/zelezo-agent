import assert from "node:assert/strict";
import test from "node:test";
import { taskId, userId } from "../lib/domain/ids.ts";
import type { Person, Task, Turn } from "../lib/domain/types.ts";
import { bootRoom } from "./boot.ts";
import { createMemoryStore } from "./store.ts";

function member(id: string, name: string, role: Person["role"]): Person {
  return { id, name, role, email: null, memberships: [{ projectId: "project", role }] };
}

test("a cursor key and a claimed agent stay on the user across a restart", async () => {
  const store = createMemoryStore();
  const secret = "test-secret-key-32bytes-minimum";
  const first = await bootRoom({ ZELEZO_SECRET_KEY: secret }, { store, secret, autostart: false });
  first.ensurePerson(member(userId.tom, "Tom", "developer"));
  assert.equal(first.handle("tom-laptop", { type: "join", personId: userId.tom }).ok, true);
  assert.equal(first.handle("tom-laptop", { type: "connect_cursor", apiKey: "cursor-test-key" }).ok, true);
  await store.saveCursorClaims({ "bc-tom": userId.tom });
  await first.flushed();

  const second = await bootRoom({ ZELEZO_SECRET_KEY: secret }, { store, secret, autostart: false });
  assert.equal(second.snapshot().cursorSync.connectedPersonIds.includes(userId.tom), true);
  assert.equal((await store.loadCursorClaims())["bc-tom"], userId.tom);
  assert.equal(second.handle("tom-laptop", { type: "join", personId: userId.tom }).ok, true);
  assert.equal(second.handle("tom-laptop", { type: "disconnect_cursor" }).ok, true);
  await second.flushed();
  assert.equal((await store.loadCursorKeys()).length, 0);
});

test("a second boot replays tasks, turns, and credentials from the store", async () => {
  const store = createMemoryStore();
  const secret = "test-secret-key-32bytes-minimum";
  const first = await bootRoom({ ZELEZO_SECRET_KEY: secret }, { store, secret, autostart: false });
  assert.equal(first.snapshot().people.length, 0);
  first.ensurePerson(member(userId.lena, "Lena", "pm"));
  first.ensurePerson(member(userId.tom, "Tom", "developer"));
  first.ensurePerson(member(userId.sara, "Sara", "developer"));
  first.handle("lena-laptop", { type: "join", personId: userId.lena });
  const saved = first.saveCredential(userId.lena, {
    provider: "openai",
    apiKey: "sk-test",
    defaultModel: "gpt-4.1-mini",
    label: "Desk",
  });
  assert.equal(saved.ok, true);
  const created = first.handle("lena-laptop", { type: "create_task", title: "Check the bounce address" });
  assert.equal(created.ok, true);
  const task = first.snapshot().tasks.find((item) => item.title === "Check the bounce address");
  assert.ok(task);
  const assigned = first.handle("lena-laptop", {
    type: "assign",
    taskId: task.id,
    assigneeId: userId.tom,
    assigneeIds: [userId.tom, userId.sara],
    agentId: null,
  });
  assert.equal(assigned.ok, true);
  const ingested = await first.recordIngest({
    personId: userId.tom,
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
  assert.equal(replayed?.assigneeId, userId.tom);
  assert.deepEqual(replayed?.assigneeIds, [userId.tom, userId.sara]);
  assert.equal(second.snapshot().credentials[0]?.label, "Desk");
  assert.equal(second.openCredential(second.snapshot().credentials[0]!.id), "sk-test");
  const turns = await second.listTurns({ taskId: task.id });
  assert.equal(turns.turns.some((turn) => turn.content === "Filed three bounce threads."), true);
  const revoked = second.revokeToken(userId.lena, second.mintToken(userId.tom, "Laptop", ["read"]).id);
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
      taskId: taskId.sortMail,
      personId: userId.tom,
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

  const page = await store.listTurns({ taskId: taskId.sortMail, limit: 10 });
  assert.equal(page.turns.length, 10);
  assert.equal(page.turns[0]?.content, "turn 5");
  assert.equal(page.turns.at(-1)?.content, "turn 14");
  assert.ok(page.nextCursor);

  const stored = await store.listTurns({ taskId: taskId.sortMail, limit: 500 });
  assert.equal(stored.turns.length, total);
  assert.equal(stored.turns[0]?.content, "turn 0");
  assert.equal(stored.nextCursor, null);
});

test("logs stay on the task under the user who produced them", async () => {
  const store = createMemoryStore();
  const task: Task = {
    id: taskId.sortMail,
    title: "Sort incoming tenant emails",
    assigneeId: userId.tom,
    assigneeIds: [userId.tom, userId.sara],
    agentId: null,
    status: "in_progress",
    projectId: "lindenhof",
    createdBy: userId.lena,
    createdAt: "2026-12-18T08:05:00.000Z",
    updatedAt: "2026-12-18T08:06:00.000Z",
  };
  await store.saveTasks([task]);
  const base: Omit<Turn, "id" | "seq" | "personId" | "content" | "sessionId"> = {
    projectId: "lindenhof",
    taskId: task.id,
    role: "assistant",
    toolName: null,
    toolCallId: null,
    toolArgs: null,
    toolResult: null,
    model: "grok-4.7",
    inputTokens: null,
    outputTokens: null,
    createdAt: "2026-12-18T08:10:00.000Z",
  };
  await store.appendTurn({ ...base, sessionId: "session-tom", personId: userId.tom, content: "from tom" });
  await store.appendTurn({ ...base, sessionId: "session-sara", personId: userId.sara, content: "from sara" });
  await store.saveTasks([{ ...task, title: "Renamed" }]);

  const tom = await store.listTurns({ taskId: task.id, personId: userId.tom });
  const sara = await store.listTurns({ taskId: task.id, personId: userId.sara });
  assert.deepEqual(tom.turns.map((turn) => turn.content), ["from tom"]);
  assert.deepEqual(sara.turns.map((turn) => turn.content), ["from sara"]);
  const loaded = await store.loadTasks();
  assert.equal(loaded[0]?.title, "Renamed");
  assert.deepEqual(loaded[0]?.assigneeIds, [userId.tom, userId.sara]);
});
