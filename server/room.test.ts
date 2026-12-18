import assert from "node:assert/strict";
import test from "node:test";
import { createBridges } from "./bridges/index.ts";
import { createManualSchedule } from "./bridges/schedule.ts";
import { createRoom } from "./room.ts";

test("a missing key keeps Grok on the mock bridge", () => {
  const bridges = createBridges({});
  assert.equal(bridges.grok?.kind, "mock");
  assert.equal(bridges.claude?.kind, "mock");
  assert.equal(bridges.opencode?.kind, "mock");
});

test("seats are presence, and an answer lets OpenCode continue", () => {
  const clock = createManualSchedule();
  const room = createRoom({ autostart: false, schedule: clock.schedule, env: {} });
  assert.equal(room.snapshot().presence.every((person) => !person.online), true);

  room.handle("sara-laptop", { type: "join", personId: "sara" });
  room.handle("sara-phone", { type: "join", personId: "sara" });
  assert.equal(room.snapshot().presence.find((person) => person.personId === "sara")?.online, true);
  room.leave("sara-laptop");
  assert.equal(room.snapshot().presence.find((person) => person.personId === "sara")?.online, true);
  room.leave("sara-phone");
  assert.equal(room.snapshot().presence.find((person) => person.personId === "sara")?.online, false);
  room.handle("lena-laptop", { type: "join", personId: "lena" });
  room.handle("lena-laptop", { type: "join", personId: "sara" });
  assert.equal(room.snapshot().presence.find((person) => person.personId === "lena")?.online, false);
  assert.equal(room.snapshot().presence.find((person) => person.personId === "sara")?.online, true);
  room.leave("lena-laptop");
  assert.equal(room.snapshot().presence.find((person) => person.personId === "sara")?.online, false);

  const blocked = room.handle("tom-laptop", {
    type: "answer",
    questionId: "q-repair",
    text: "Write a reply draft",
  });
  assert.equal(blocked.ok, false);

  room.handle("tom-laptop", { type: "join", personId: "tom" });
  const answered = room.handle("tom-laptop", {
    type: "answer",
    questionId: "q-repair",
    text: "Write a reply draft",
  });
  assert.equal(answered.ok, true);
  const mid = room.snapshot();
  assert.equal(mid.questions.find((question) => question.id === "q-repair")?.answer, "Write a reply draft");
  assert.equal(mid.tasks.find((task) => task.id === "reply-drafts")?.status, "in_progress");
  assert.match(mid.activity.opencode ?? "", /reply draft/i);

  clock.flush();
  assert.match(room.snapshot().activity.opencode ?? "", /draft/i);

  const twice = room.handle("tom-laptop", {
    type: "answer",
    questionId: "q-repair",
    text: "Only forward to the caretaker",
  });
  assert.equal(twice.ok, false);
});

test("anyone seated can add a task and assign it", () => {
  const clock = createManualSchedule();
  const room = createRoom({ autostart: false, schedule: clock.schedule, env: {} });
  room.handle("lena-laptop", { type: "join", personId: "lena" });
  const created = room.handle("lena-laptop", { type: "create_task", title: "Check the bounce address" });
  assert.equal(created.ok, true);
  const task = room.snapshot().tasks.find((item) => item.title === "Check the bounce address");
  assert.ok(task);
  assert.equal(task.status, "up_next");
  const assigned = room.handle("lena-laptop", {
    type: "assign",
    taskId: task.id,
    assigneeId: "tom",
    agentId: "claude",
  });
  assert.equal(assigned.ok, true);
  const next = room.snapshot().tasks.find((item) => item.id === task.id);
  assert.equal(next?.assigneeId, "tom");
  assert.equal(next?.agentId, "claude");
  assert.equal(next?.status, "in_progress");
});
