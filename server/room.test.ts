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

test("Sara and Tom connect their own Cursor keys and the room merges agents", async () => {
  const clock = createManualSchedule();
  const room = createRoom({
    autostart: false,
    schedule: clock.schedule,
    env: {},
    cursorClient: null,
    cursorPollMs: 60_000,
  });

  const byKey: Record<string, Array<{ id: string; name: string; status: string; url: string; createdAt: string; updatedAt: string; latestRunId: null }>> = {
    "sara-key": [
      {
        id: "bc-sara-1",
        name: "Sara reply drafts",
        status: "ACTIVE",
        url: "https://cursor.com/agents/bc-sara-1",
        createdAt: "2026-12-18T12:00:00.000Z",
        updatedAt: "2026-12-18T12:05:00.000Z",
        latestRunId: null,
      },
    ],
    "tom-key": [
      {
        id: "bc-tom-1",
        name: "Tom sort mail",
        status: "IDLE",
        url: "https://cursor.com/agents/bc-tom-1",
        createdAt: "2026-12-18T11:00:00.000Z",
        updatedAt: "2026-12-18T11:30:00.000Z",
        latestRunId: null,
      },
    ],
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const headers = init?.headers as { authorization?: string } | undefined;
    const header = String(headers?.authorization ?? "");
    const decoded = Buffer.from(header.replace(/^Basic\s+/i, ""), "base64").toString("utf8");
    const key = decoded.split(":")[0] ?? "";
    if (String(_input).includes("/v1/agents?") && !String(_input).includes("/runs/")) {
      return new Response(JSON.stringify({ items: byKey[key] ?? [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  try {
    room.handle("sara-laptop", { type: "join", personId: "sara" });
    room.handle("tom-laptop", { type: "join", personId: "tom" });
    assert.equal(room.handle("sara-laptop", { type: "connect_cursor", apiKey: "sara-key" }).ok, true);
    assert.equal(room.handle("tom-laptop", { type: "connect_cursor", apiKey: "tom-key" }).ok, true);
    await room.syncCursor();
    const snap = room.snapshot();
    assert.deepEqual(snap.cursorSync.connectedPersonIds.sort(), ["sara", "tom"]);
    assert.equal(snap.liveAgents.length, 2);
    assert.equal(snap.liveAgents.find((agent) => agent.id === "bc-sara-1")?.ownerId, "sara");
    assert.equal(snap.liveAgents.find((agent) => agent.id === "bc-tom-1")?.ownerId, "tom");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
