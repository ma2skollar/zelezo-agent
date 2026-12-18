import assert from "node:assert/strict";
import test from "node:test";
import { createCursorClient, pullLiveAgents } from "./client.ts";

test("pullLiveAgents maps Cursor list + run status and owners", async () => {
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/v1/agents?") && !url.includes("/runs/")) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "bc-sara-1",
              name: "Reply drafts",
              status: "ACTIVE",
              url: "https://cursor.com/agents/bc-sara-1",
              createdAt: "2026-12-18T12:00:00.000Z",
              updatedAt: "2026-12-18T12:05:00.000Z",
              latestRunId: "run-1",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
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
    return new Response("not found", { status: 404 });
  };

  const client = createCursorClient("test-key", fetchImpl, "https://api.cursor.com");
  const live = await pullLiveAgents(client, { "bc-sara-1": "sara" });
  assert.equal(live.length, 1);
  assert.equal(live[0]?.id, "bc-sara-1");
  assert.equal(live[0]?.ownerId, "sara");
  assert.equal(live[0]?.runStatus, "RUNNING");
  assert.equal(calls.some((url) => url.includes("/v1/agents?")), true);
});

test("getUsage reads totalUsage for one agent on the Cursor account", async () => {
  const urls: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    urls.push(String(input));
    return new Response(
      JSON.stringify({
        totalUsage: {
          inputTokens: 10,
          outputTokens: 4,
          cacheWriteTokens: 2,
          cacheReadTokens: 8,
          totalTokens: 24,
        },
        runs: [],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const client = createCursorClient("test-key", fetchImpl, "https://api.cursor.com");
  const usage = await client.getUsage("bc-sara-1");
  assert.equal(usage.totalTokens, 24);
  assert.equal(usage.inputTokens, 10);
  assert.equal(urls[0], "https://api.cursor.com/v1/agents/bc-sara-1/usage");
});

test("sendRun steers a busy agent and follows up when the run is idle", async () => {
  const bodies: Array<{ url: string; method: string; body: string }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    bodies.push({ url: String(input), method: init?.method ?? "GET", body: String(init?.body ?? "") });
    const payload = bodies.length === 1 ? { delivery: "steered" } : { run: { status: "CREATING" } };
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const client = createCursorClient("test-key", fetchImpl, "https://api.cursor.com");
  const steered = await client.sendRun("bc-sara-1", "Keep the rent folder", true);
  const followed = await client.sendRun("bc-sara-1", "Start the next batch", false);
  assert.equal(steered.delivery, "steered");
  assert.equal(followed.delivery, "CREATING");
  assert.equal(bodies[0]?.method, "POST");
  assert.match(bodies[0]?.url ?? "", /\/v1\/agents\/bc-sara-1\/runs$/);
  assert.deepEqual(JSON.parse(bodies[0]?.body ?? "{}"), { prompt: { text: "Keep the rent folder" }, delivery: "steer" });
  assert.deepEqual(JSON.parse(bodies[1]?.body ?? "{}"), { prompt: { text: "Start the next batch" } });
});

test("getConversation reads the legacy transcript and treats a missing agent as empty", async () => {
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith("/bc-gone/conversation")) return new Response("missing", { status: 404 });
    if (url.endsWith("/conversation")) {
      return new Response(
        JSON.stringify({
          id: "bc-sara-1",
          messages: [
            { id: "m1", type: "user_message", text: "Draft the rent reply" },
            { id: "m2", type: "assistant_message", text: "  " },
            { id: "m3", type: "assistant_message", text: "Here is the draft." },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("missing", { status: 404 });
  };
  const client = createCursorClient("test-key", fetchImpl, "https://api.cursor.com");
  const messages = await client.getConversation("bc-sara-1");
  assert.deepEqual(
    messages.map((message) => message.text),
    ["Draft the rent reply", "Here is the draft."],
  );
  assert.deepEqual(await client.getConversation("bc-gone"), []);
});
