import assert from "node:assert/strict";
import test from "node:test";
import { createBridges } from "./bridges/index.ts";
import { createRoom } from "./room.ts";

test("the only built-in bridge is the in-app SDK, not a demo agent", () => {
  const bridges = createBridges();
  assert.deepEqual(Object.keys(bridges), ["sdk"]);
  assert.equal(bridges.sdk?.kind, "sdk");
});

test("seats are presence across sockets", () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null });
  assert.equal(room.snapshot().presence.every((person) => !person.online), true);

  room.handle("sara-laptop", { type: "join", personId: "sara" });
  room.handle("sara-phone", { type: "join", personId: "sara" });
  assert.equal(room.snapshot().presence.find((person) => person.personId === "sara")?.online, true);
  room.leave("sara-laptop");
  assert.equal(room.snapshot().presence.find((person) => person.personId === "sara")?.online, true);
  room.leave("sara-phone");
  assert.equal(room.snapshot().presence.find((person) => person.personId === "sara")?.online, false);
});

test("the PM can add a task without a demo agent", () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null });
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
    agentId: null,
  });
  assert.equal(assigned.ok, true);
  const next = room.snapshot().tasks.find((item) => item.id === task.id);
  assert.equal(next?.assigneeId, "tom");
  assert.equal(next?.agentId, null);
});

test("a developer cannot create tasks or assign someone else", () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null });
  room.handle("tom-laptop", { type: "join", personId: "tom" });
  const created = room.handle("tom-laptop", { type: "create_task", title: "Secret task" });
  assert.equal(created.ok, false);

  const assigned = room.handle("tom-laptop", {
    type: "assign",
    taskId: "test-mail",
    assigneeId: "sara",
    agentId: null,
  });
  assert.equal(assigned.ok, false);

  const own = room.handle("tom-laptop", {
    type: "assign",
    taskId: "test-mail",
    assigneeId: "tom",
    agentId: null,
  });
  assert.equal(own.ok, true);

  const extra = room.handle("tom-laptop", {
    type: "assign",
    taskId: "test-mail",
    assigneeId: "tom",
    assigneeIds: ["sara"],
    agentId: null,
  });
  assert.equal(extra.ok, false);
});

test("assigning a Cursor agent requires it in the live pull", async () => {
  const room = createRoom({
    autostart: false,
    env: {},
    cursorClient: null,
    cursorPollMs: 60_000,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const headers = init?.headers as { authorization?: string } | undefined;
    const header = String(headers?.authorization ?? "");
    const decoded = Buffer.from(header.replace(/^Basic\s+/i, ""), "base64").toString("utf8");
    const key = decoded.split(":")[0] ?? "";
    if (String(_input).includes("/v1/agents?") && !String(_input).includes("/runs/")) {
      const items =
        key === "sara-key"
          ? [
              {
                id: "bc-sara-1",
                name: "Sara reply drafts",
                status: "ACTIVE",
                url: "https://cursor.com/agents/bc-sara-1",
                createdAt: "2026-12-18T12:00:00.000Z",
                updatedAt: "2026-12-18T12:05:00.000Z",
                latestRunId: null,
              },
            ]
          : [];
      return new Response(JSON.stringify({ items }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  try {
    room.handle("sara-laptop", { type: "join", personId: "sara" });
    room.handle("sara-laptop", { type: "connect_cursor", apiKey: "sara-key" });
    await room.syncCursor();
    assert.equal(room.snapshot().liveAgents.length, 1);
    assert.equal(room.snapshot().agents.length, 0);

    const missing = room.handle("sara-laptop", {
      type: "assign",
      taskId: "reply-drafts",
      assigneeId: "sara",
      agentId: "bc-unknown",
    });
    assert.equal(missing.ok, false);

    const linked = room.handle("sara-laptop", {
      type: "assign",
      taskId: "reply-drafts",
      assigneeId: "sara",
      agentId: "bc-sara-1",
    });
    assert.equal(linked.ok, true);
    assert.equal(room.snapshot().tasks.find((task) => task.id === "reply-drafts")?.agentId, "bc-sara-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Sara and Tom connect their own Cursor keys and the room merges agents", async () => {
  const room = createRoom({
    autostart: false,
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
    assert.equal(snap.agents.length, 0);
    assert.equal(snap.liveAgents.find((agent) => agent.id === "bc-sara-1")?.ownerId, "sara");
    assert.equal(snap.liveAgents.find((agent) => agent.id === "bc-tom-1")?.ownerId, "tom");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the room starts with no activity and zero token spend", () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null });
  const snap = room.snapshot();
  assert.equal(snap.events.length, 0);
  assert.deepEqual(snap.tokenSpend, {});
  assert.ok(snap.emails.some((email) => email.threadId === "heat"));
});

test("Lena can turn the two-address heating thread into one task", () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null });
  room.handle("lena-laptop", { type: "join", personId: "lena" });
  const denied = room.handle("tom-laptop", { type: "join", personId: "tom" });
  assert.equal(denied.ok, true);
  assert.equal(room.handle("tom-laptop", { type: "create_from_email", emailId: "heat-1" }).ok, false);

  const created = room.handle("lena-laptop", { type: "create_from_email", emailId: "heat-1" });
  assert.equal(created.ok, true);
  const snap = room.snapshot();
  const heat = snap.emails.filter((email) => email.threadId === "heat");
  assert.equal(heat.length, 2);
  assert.ok(heat.every((email) => email.taskId));
  assert.equal(heat[0]?.taskId, heat[1]?.taskId);
  assert.ok(snap.tasks.some((task) => task.id === heat[0]?.taskId));
  assert.ok(snap.events.some((event) => event.type === "email_linked"));
  assert.equal(room.handle("lena-laptop", { type: "create_from_email", emailId: "heat-2" }).ok, false);
});
