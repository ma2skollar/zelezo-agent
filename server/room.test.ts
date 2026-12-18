import assert from "node:assert/strict";
import test from "node:test";
import { createBridges } from "./bridges/index.ts";
import { createManualSchedule } from "./bridges/schedule.ts";
import { createRoom } from "./room.ts";

test("every catalog agent is registered as a Grok Build bridge", () => {
  const bridges = createBridges({});
  assert.equal(bridges["grok-lena"]?.kind, "mock");
  assert.equal(bridges["grok-tom"]?.kind, "mock");
  assert.equal(bridges["grok-sara"]?.kind, "mock");
});

test("seats are presence, and Sara's answer lets her Grok Build agent continue", () => {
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
  const denied = room.handle("tom-laptop", {
    type: "answer",
    questionId: "q-repair",
    text: "Write a reply draft",
  });
  assert.equal(denied.ok, false);

  room.handle("sara-laptop", { type: "join", personId: "sara" });
  const answered = room.handle("sara-laptop", {
    type: "answer",
    questionId: "q-repair",
    text: "Write a reply draft",
  });
  assert.equal(answered.ok, true);
  const mid = room.snapshot();
  assert.equal(mid.questions.find((question) => question.id === "q-repair")?.answer, "Write a reply draft");
  assert.equal(mid.tasks.find((task) => task.id === "reply-drafts")?.status, "in_progress");
  assert.match(mid.activity["grok-sara"] ?? "", /reply draft/i);

  clock.flush();
  assert.match(room.snapshot().activity["grok-sara"] ?? "", /draft/i);

  const twice = room.handle("sara-laptop", {
    type: "answer",
    questionId: "q-repair",
    text: "Only forward to the caretaker",
  });
  assert.equal(twice.ok, false);
});

test("the PM can add a task and assign a Grok Build agent", () => {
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
    agentId: "grok-tom",
  });
  assert.equal(assigned.ok, true);
  const next = room.snapshot().tasks.find((item) => item.id === task.id);
  assert.equal(next?.assigneeId, "tom");
  assert.equal(next?.agentId, "grok-tom");
  assert.equal(next?.status, "in_progress");
});

test("a developer cannot create tasks or assign someone else's agent", () => {
  const clock = createManualSchedule();
  const room = createRoom({ autostart: false, schedule: clock.schedule, env: {}, cursorClient: null });
  room.handle("tom-laptop", { type: "join", personId: "tom" });
  const created = room.handle("tom-laptop", { type: "create_task", title: "Secret task" });
  assert.equal(created.ok, false);

  const assigned = room.handle("tom-laptop", {
    type: "assign",
    taskId: "test-mail",
    assigneeId: "sara",
    agentId: "grok-sara",
  });
  assert.equal(assigned.ok, false);

  const own = room.handle("tom-laptop", {
    type: "assign",
    taskId: "test-mail",
    assigneeId: "tom",
    agentId: "grok-tom",
  });
  assert.equal(own.ok, true);
});

test("Sara can claim a live Cursor agent for herself", async () => {
  const clock = createManualSchedule();
  const client = {
    async listAgents() {
      return [
        {
          id: "bc-sara-1",
          name: "Reply drafts",
          status: "ACTIVE",
          url: "https://cursor.com/agents/bc-sara-1",
          createdAt: "2026-12-18T12:00:00.000Z",
          updatedAt: "2026-12-18T12:05:00.000Z",
          latestRunId: "run-1",
        },
      ];
    },
    async getRun() {
      return {
        id: "run-1",
        agentId: "bc-sara-1",
        status: "RUNNING",
        createdAt: "2026-12-18T12:04:00.000Z",
        updatedAt: "2026-12-18T12:05:00.000Z",
      };
    },
  };
  const room = createRoom({
    autostart: false,
    schedule: clock.schedule,
    env: {},
    cursorClient: client,
    cursorPollMs: 60_000,
  });
  await room.syncCursor();
  assert.equal(room.snapshot().cursorSync.configured, true);
  assert.equal(room.snapshot().liveAgents[0]?.id, "bc-sara-1");

  room.handle("sara-laptop", { type: "join", personId: "sara" });
  const claimed = room.handle("sara-laptop", {
    type: "claim_agent",
    cursorAgentId: "bc-sara-1",
    ownerId: "sara",
  });
  assert.equal(claimed.ok, true);
  assert.equal(room.snapshot().liveAgents[0]?.ownerId, "sara");
});
