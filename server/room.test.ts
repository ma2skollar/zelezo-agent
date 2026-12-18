import assert from "node:assert/strict";
import test from "node:test";
import { isUuid, taskId, userId } from "../lib/domain/ids.ts";
import { viewFor } from "../lib/domain/view.ts";
import { createBridges } from "./bridges/index.ts";
import { createRoom } from "./room.ts";
import { createMemoryStore } from "./store.ts";

test("the only built-in bridge is the in-app SDK, not a demo agent", () => {
  const bridges = createBridges();
  assert.deepEqual(Object.keys(bridges), ["sdk"]);
  assert.equal(bridges.sdk?.kind, "sdk");
});

test("seats are presence across sockets", () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null });
  assert.equal(room.snapshot().presence.every((person) => !person.online), true);

  room.handle("sara-laptop", { type: "join", personId: userId.sara });
  room.handle("sara-phone", { type: "join", personId: userId.sara });
  assert.equal(room.snapshot().presence.find((person) => person.personId === userId.sara)?.online, true);
  room.leave("sara-laptop");
  assert.equal(room.snapshot().presence.find((person) => person.personId === userId.sara)?.online, true);
  room.leave("sara-phone");
  assert.equal(room.snapshot().presence.find((person) => person.personId === userId.sara)?.online, false);
});

test("a Cursor key saved on the account loads that person's agents", async () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null, cursorPollMs: 60_000 });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).includes("/v1/agents?") && !String(input).includes("/runs/")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "bc-account-1",
              name: "Account agent",
              status: "ACTIVE",
              url: "https://cursor.com/agents/bc-account-1",
              createdAt: "2026-12-18T12:00:00.000Z",
              updatedAt: "2026-12-18T12:05:00.000Z",
              latestRunId: null,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const saved = room.connectCursor(userId.sara, "sara-account-key");
    assert.equal(saved.ok, true);
    await room.syncCursor();
    assert.equal(room.snapshot().cursorSync.connectedPersonIds.includes(userId.sara), true);
    assert.equal(room.snapshot().liveAgents.some((agent) => agent.id === "bc-account-1" && agent.ownerId === userId.sara), true);
    assert.equal(room.disconnectCursor(userId.sara).ok, true);
    assert.equal(room.snapshot().cursorSync.connectedPersonIds.includes(userId.sara), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a Cursor key stored on the user is loaded and checked", async () => {
  const store = createMemoryStore();
  const secret = "test-secret-key-32bytes-minimum";
  const writer = createRoom({ autostart: false, env: {}, cursorClient: null, store, secret, cursorPollMs: 60_000 });
  writer.ensurePerson({ id: userId.sara, name: "Sara", role: "developer", email: null, memberships: [] });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = init?.headers as { authorization?: string } | undefined;
    const decoded = Buffer.from(String(headers?.authorization ?? "").replace(/^Basic\s+/i, ""), "base64").toString("utf8");
    const key = decoded.split(":")[0] ?? "";
    if (key === "bad-key") return new Response(JSON.stringify({ error: { message: "Invalid User API Key" } }), { status: 401 });
    if (String(input).includes("/v1/agents?") && !String(input).includes("/runs/")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "bc-stored-1",
              name: "Stored agent",
              status: "ACTIVE",
              url: "https://cursor.com/agents/bc-stored-1",
              createdAt: "2026-12-18T12:00:00.000Z",
              updatedAt: "2026-12-18T12:05:00.000Z",
              latestRunId: null,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    const rejected = await writer.checkCursorKey("bad-key");
    assert.equal(rejected.ok, false);
    assert.equal((await store.loadCursorKeys()).length, 0);

    assert.equal(writer.connectCursor(userId.sara, "sara-key").ok, true);
    await writer.flushed();
    const reader = createRoom({ autostart: false, env: {}, cursorClient: null, store, secret, cursorPollMs: 60_000 });
    assert.equal(reader.snapshot().cursorSync.connectedPersonIds.includes(userId.sara), false);
    const status = await reader.cursorKeyStatus(userId.sara);
    assert.equal(status.state, "healthy");
    assert.equal(reader.snapshot().cursorSync.keys.find((item) => item.personId === userId.sara)?.state, "healthy");
    await reader.syncCursor();
    assert.equal(reader.snapshot().liveAgents.some((agent) => agent.id === "bc-stored-1" && agent.ownerId === userId.sara), true);

    assert.equal(writer.connectCursor(userId.sara, "bad-key").ok, true);
    await writer.flushed();
    const invalid = await reader.cursorKeyStatus(userId.sara);
    assert.equal(invalid.state, "invalid");
    assert.match(invalid.detail ?? "", /Invalid User API Key/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("signing in loads the Cursor key from the user document for the whole session", async () => {
  const store = createMemoryStore();
  const secret = "test-secret-key-32bytes-minimum";
  const writer = createRoom({ autostart: false, env: {}, cursorClient: null, store, secret, cursorPollMs: 60_000 });
  writer.ensurePerson({ id: userId.sara, name: "Sara", role: "developer", email: null, memberships: [] });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = init?.headers as { authorization?: string } | undefined;
    const decoded = Buffer.from(String(headers?.authorization ?? "").replace(/^Basic\s+/i, ""), "base64").toString("utf8");
    const key = decoded.split(":")[0] ?? "";
    const agentId = key === "sara-key-2" ? "bc-rewritten" : "bc-session-1";
    if (String(input).includes("/v1/agents?") && !String(input).includes("/runs/")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: agentId,
              name: "Session agent",
              status: "ACTIVE",
              url: `https://cursor.com/agents/${agentId}`,
              createdAt: "2026-12-18T12:00:00.000Z",
              updatedAt: "2026-12-18T12:05:00.000Z",
              latestRunId: null,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    assert.equal(writer.connectCursor(userId.sara, "sara-key").ok, true);
    await writer.flushed();
    const session = createRoom({ autostart: false, env: {}, cursorClient: null, store, secret, cursorPollMs: 60_000 });
    assert.equal(session.snapshot().cursorSync.connectedPersonIds.includes(userId.sara), false);
    assert.equal(session.snapshot().liveAgents.length, 0);

    const loaded = await session.loadAccountCursorKey(userId.sara);
    assert.equal(loaded.state, "healthy");
    const mine = viewFor(session.snapshot(), userId.sara);
    assert.equal(mine.cursorSync.keys.find((item) => item.personId === userId.sara)?.state, "healthy");
    assert.equal(mine.liveAgents.some((agent) => agent.id === "bc-session-1" && agent.ownerId === userId.sara), true);

    assert.equal(writer.connectCursor(userId.sara, "sara-key-2").ok, true);
    await writer.flushed();
    assert.equal(session.snapshot().liveAgents.some((agent) => agent.id === "bc-session-1"), true);
    const rewritten = await session.loadAccountCursorKey(userId.sara);
    assert.equal(rewritten.state, "healthy");
    assert.equal(session.snapshot().liveAgents.some((agent) => agent.id === "bc-rewritten" && agent.ownerId === userId.sara), true);
    assert.equal(session.snapshot().liveAgents.some((agent) => agent.id === "bc-session-1"), false);

    assert.equal(writer.disconnectCursor(userId.sara).ok, true);
    await writer.flushed();
    const cleared = await session.loadAccountCursorKey(userId.sara);
    assert.equal(cleared.state, "missing");
    assert.equal(session.snapshot().liveAgents.some((agent) => agent.ownerId === userId.sara), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the PM can add a task without a demo agent", () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null });
  room.handle("lena-laptop", { type: "join", personId: userId.lena });
  const created = room.handle("lena-laptop", { type: "create_task", title: "Check the bounce address" });
  assert.equal(created.ok, true);
  const task = room.snapshot().tasks.find((item) => item.title === "Check the bounce address");
  assert.ok(task);
  assert.equal(isUuid(task.id), true);
  assert.equal(task.status, "up_next");
  const assigned = room.handle("lena-laptop", {
    type: "assign",
    taskId: task.id,
    assigneeId: userId.tom,
    agentId: null,
  });
  assert.equal(assigned.ok, true);
  const next = room.snapshot().tasks.find((item) => item.id === task.id);
  assert.equal(next?.assigneeId, userId.tom);
  assert.equal(next?.agentId, null);
});

test("a developer cannot create tasks or assign someone else", () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null });
  room.handle("tom-laptop", { type: "join", personId: userId.tom });
  const created = room.handle("tom-laptop", { type: "create_task", title: "Secret task" });
  assert.equal(created.ok, false);

  const assigned = room.handle("tom-laptop", {
    type: "assign",
    taskId: taskId.testMail,
    assigneeId: userId.sara,
    agentId: null,
  });
  assert.equal(assigned.ok, false);

  const own = room.handle("tom-laptop", {
    type: "assign",
    taskId: taskId.testMail,
    assigneeId: userId.tom,
    agentId: null,
  });
  assert.equal(own.ok, true);

  const extra = room.handle("tom-laptop", {
    type: "assign",
    taskId: taskId.testMail,
    assigneeId: userId.tom,
    assigneeIds: [userId.sara],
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
    room.handle("sara-laptop", { type: "join", personId: userId.sara });
    room.handle("sara-laptop", { type: "connect_cursor", apiKey: "sara-key" });
    await room.syncCursor();
    assert.equal(room.snapshot().liveAgents.length, 1);
    assert.equal(room.snapshot().agents.length, 0);

    const missing = room.handle("sara-laptop", {
      type: "assign",
      taskId: taskId.replyDrafts,
      assigneeId: userId.sara,
      agentId: "bc-unknown",
    });
    assert.equal(missing.ok, false);

    const linked = await room.handle("sara-laptop", {
      type: "assign",
      taskId: taskId.replyDrafts,
      assigneeId: userId.sara,
      agentId: "bc-sara-1",
    });
    assert.equal(linked.ok, true);
    assert.equal(room.snapshot().tasks.find((task) => task.id === taskId.replyDrafts)?.agentId, "bc-sara-1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a Cursor usage limit is shown as an error and does not link an agent", async () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null, cursorPollMs: 60_000 });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      return new Response(
        JSON.stringify({ error: { code: "usage_limit_exceeded", message: "Your prepaid balance is used up." } }),
        { status: 400, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    room.handle("sara-laptop", { type: "join", personId: userId.sara });
    room.handle("sara-laptop", { type: "connect_cursor", apiKey: "sara-key" });
    const launched = await room.handle("sara-laptop", {
      type: "assign",
      taskId: taskId.replyDrafts,
      assigneeId: userId.sara,
      agentId: "__new__",
    });
    assert.equal(launched.ok, false);
    if (!launched.ok) assert.match(launched.message, /prepaid balance is used up/i);
    const update = room.snapshot().events.find((event) => event.taskId === taskId.replyDrafts && event.type === "agent_update");
    assert.match(update?.body ?? "", /prepaid balance is used up/i);
    assert.equal(room.snapshot().tasks.find((task) => task.id === taskId.replyDrafts)?.agentId, null);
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
    room.handle("sara-laptop", { type: "join", personId: userId.sara });
    room.handle("tom-laptop", { type: "join", personId: userId.tom });
    assert.equal(room.handle("sara-laptop", { type: "connect_cursor", apiKey: "sara-key" }).ok, true);
    assert.equal(room.handle("tom-laptop", { type: "connect_cursor", apiKey: "tom-key" }).ok, true);
    await room.syncCursor();
    const snap = room.snapshot();
    assert.deepEqual(snap.cursorSync.connectedPersonIds.sort(), [userId.sara, userId.tom].sort());
    assert.equal(snap.liveAgents.length, 2);
    assert.equal(snap.agents.length, 0);
    assert.equal(snap.liveAgents.find((agent) => agent.id === "bc-sara-1")?.ownerId, userId.sara);
    assert.equal(snap.liveAgents.find((agent) => agent.id === "bc-tom-1")?.ownerId, userId.tom);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a command steers a running Cursor agent and is refused for someone else's agent", async () => {
  const room = createRoom({
    autostart: false,
    env: {},
    cursorClient: null,
    cursorPollMs: 60_000,
  });
  const posts: Array<{ url: string; body: string }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = init?.headers as { authorization?: string } | undefined;
    const header = String(headers?.authorization ?? "");
    const key = Buffer.from(header.replace(/^Basic\s+/i, ""), "base64").toString("utf8").split(":")[0] ?? "";
    if (url.includes("/runs/run-1")) {
      return new Response(
        JSON.stringify({
          id: "run-1",
          agentId: "bc-sara-1",
          status: "RUNNING",
          createdAt: "2026-12-18T12:04:00.000Z",
          updatedAt: "2026-12-18T12:05:00.000Z",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (init?.method === "POST" && url.includes("/runs")) {
      posts.push({ url, body: String(init.body ?? "") });
      assert.equal(key, "sara-key");
      return new Response(JSON.stringify({ delivery: "steered" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/v1/agents?")) {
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
                latestRunId: "run-1",
              },
            ]
          : [];
      return new Response(JSON.stringify({ items }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  try {
    room.handle("sara-laptop", { type: "join", personId: userId.sara });
    room.handle("tom-laptop", { type: "join", personId: userId.tom });
    room.handle("lena-laptop", { type: "join", personId: userId.lena });
    assert.equal(room.handle("sara-laptop", { type: "connect_cursor", apiKey: "sara-key" }).ok, true);
    await room.syncCursor();
    const refused = await room.handle("tom-laptop", {
      type: "instruct",
      agentId: "bc-sara-1",
      taskId: taskId.replyDrafts,
      text: "Change the tone",
    });
    assert.equal(refused.ok, false);
    const sent = await room.handle("lena-laptop", {
      type: "instruct",
      agentId: "bc-sara-1",
      taskId: taskId.replyDrafts,
      text: "Keep the house notes in the draft",
    });
    assert.equal(sent.ok, true);
    assert.equal(posts.length, 1);
    assert.deepEqual(JSON.parse(posts[0]?.body ?? "{}"), {
      prompt: { text: "Keep the house notes in the draft" },
      delivery: "steer",
    });
    const snap = room.snapshot();
    assert.equal(snap.tasks.find((task) => task.id === taskId.replyDrafts)?.status, "in_progress");
    assert.equal(
      snap.events.some((event) => event.type === "agent_update" && event.body.includes("house notes")),
      true,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Budget sums usage from each person's Cursor account", async () => {
  const room = createRoom({
    autostart: false,
    env: {},
    cursorClient: null,
    cursorPollMs: 60_000,
    usagePollMs: 0,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = init?.headers as { authorization?: string } | undefined;
    const key = Buffer.from(String(headers?.authorization ?? "").replace(/^Basic\s+/i, ""), "base64")
      .toString("utf8")
      .split(":")[0];
    if (url.endsWith("/usage")) {
      const totalTokens = key === "sara-key" ? 24 : 7;
      return new Response(
        JSON.stringify({
          totalUsage: {
            inputTokens: totalTokens - 4,
            outputTokens: 4,
            cacheWriteTokens: 0,
            cacheReadTokens: 0,
            totalTokens,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/v1/agents?")) {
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
          : [
              {
                id: "bc-tom-1",
                name: "Tom sort mail",
                status: "IDLE",
                url: "https://cursor.com/agents/bc-tom-1",
                createdAt: "2026-12-18T11:00:00.000Z",
                updatedAt: "2026-12-18T11:30:00.000Z",
                latestRunId: null,
              },
            ];
      return new Response(JSON.stringify({ items }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  try {
    room.handle("sara-laptop", { type: "join", personId: userId.sara });
    room.handle("tom-laptop", { type: "join", personId: userId.tom });
    assert.equal(room.handle("sara-laptop", { type: "connect_cursor", apiKey: "sara-key" }).ok, true);
    assert.equal(room.handle("tom-laptop", { type: "connect_cursor", apiKey: "tom-key" }).ok, true);
    await room.syncCursor();
    const snap = room.snapshot();
    const sara = snap.cursorUsage.accounts.find((account) => account.personId === userId.sara);
    const tom = snap.cursorUsage.accounts.find((account) => account.personId === userId.tom);
    assert.equal(sara?.totalTokens, 24);
    assert.equal(sara?.inputTokens, 20);
    assert.equal(sara?.agentCount, 1);
    assert.equal(tom?.totalTokens, 7);
    const developer = viewFor(snap, userId.sara);
    assert.deepEqual(
      developer.cursorUsage.accounts.map((account) => account.personId),
      [userId.sara],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Budget includes archived agents and the account dollar limit", async () => {
  const room = createRoom({
    autostart: false,
    env: {},
    cursorClient: null,
    cursorPollMs: 60_000,
    usagePollMs: 0,
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/v1/me")) {
      return new Response(JSON.stringify({ userEmail: "sara@lindenhof.test" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/teams/spend")) {
      return new Response(
        JSON.stringify({
          teamMemberSpend: [
            {
              email: "sara@lindenhof.test",
              spendCents: 1500,
              overallSpendCents: 4000,
              effectivePerUserLimitDollars: 50,
            },
          ],
          totalPages: 1,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.endsWith("/usage")) {
      const archived = url.includes("bc-archived");
      return new Response(
        JSON.stringify({
          totalUsage: {
            inputTokens: archived ? 3 : 10,
            outputTokens: 1,
            cacheWriteTokens: 0,
            cacheReadTokens: 0,
            totalTokens: archived ? 4 : 11,
          },
          cost: { chargedCents: archived ? 80 : 120 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/v1/agents?") && url.includes("includeArchived=true")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "bc-sara-1",
              name: "Sara reply drafts",
              status: "ACTIVE",
              url: "https://cursor.com/agents/bc-sara-1",
              createdAt: "2026-12-18T12:00:00.000Z",
              updatedAt: "2026-12-18T12:05:00.000Z",
            },
            {
              id: "bc-archived",
              name: "Old draft",
              status: "ARCHIVED",
              url: "https://cursor.com/agents/bc-archived",
              createdAt: "2026-12-01T12:00:00.000Z",
              updatedAt: "2026-12-02T12:00:00.000Z",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/v1/agents?")) {
      return new Response(
        JSON.stringify({
          items: [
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
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  try {
    room.handle("sara-laptop", { type: "join", personId: userId.sara });
    assert.equal(room.handle("sara-laptop", { type: "connect_cursor", apiKey: "sara-key" }).ok, true);
    await room.syncCursor();
    const snap = room.snapshot();
    assert.equal(snap.liveAgents.some((agent) => agent.id === "bc-archived"), false);
    const sara = snap.cursorUsage.accounts.find((account) => account.personId === userId.sara);
    assert.equal(sara?.agentCount, 2);
    assert.equal(sara?.archivedAgentCount, 1);
    assert.equal(sara?.totalTokens, 15);
    assert.equal(sara?.chargedCents, 200);
    assert.equal(sara?.spendCents, 1500);
    assert.equal(sara?.overallSpendCents, 4000);
    assert.equal(sara?.limitDollars, 50);
    assert.equal(sara?.moneyNote, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
