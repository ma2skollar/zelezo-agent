import assert from "node:assert/strict";
import test from "node:test";
import { createCursorClient, cursorApiError, pullLiveAgents } from "./client.ts";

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

test("usage_limit_exceeded becomes a readable launch error", () => {
  const error = cursorApiError(
    400,
    JSON.stringify({
      error: {
        code: "usage_limit_exceeded",
        message: "Your prepaid balance is used up. Add funds or enable auto top-up in your billing settings to keep going.",
      },
    }),
  );
  assert.match(error.message, /prepaid balance is used up/i);
  assert.doesNotMatch(error.message, /\{/);
});

test("createAgent throws the readable Cursor error", async () => {
  const fetchImpl: typeof fetch = async () =>
    new Response(
      JSON.stringify({ error: { code: "usage_limit_exceeded", message: "balance used up" } }),
      { status: 400, headers: { "content-type": "application/json" } },
    );
  const client = createCursorClient("test-key", fetchImpl, "https://api.cursor.com");
  await assert.rejects(() => client.createAgent({ prompt: "Do the task", name: "Sort mail" }), /prepaid balance is used up/i);
});

test("createAgent, createRun, and getUsage hit the Cloud Agents API", async () => {
  const posts: Array<{ url: string; body: unknown }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    if (init?.method === "POST" && url.endsWith("/v1/agents")) {
      posts.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(
        JSON.stringify({
          agent: {
            id: "bc-new-1",
            name: "Sort mail",
            status: "ACTIVE",
            url: "https://cursor.com/agents/bc-new-1",
            createdAt: "2026-12-18T16:00:00.000Z",
            updatedAt: "2026-12-18T16:00:00.000Z",
            latestRunId: "run-new",
          },
          run: {
            id: "run-new",
            agentId: "bc-new-1",
            status: "CREATING",
            createdAt: "2026-12-18T16:00:00.000Z",
            updatedAt: "2026-12-18T16:00:00.000Z",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (init?.method === "POST" && url.includes("/runs")) {
      posts.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(
        JSON.stringify({
          id: "run-2",
          agentId: "bc-sara-1",
          status: "RUNNING",
          createdAt: "2026-12-18T16:01:00.000Z",
          updatedAt: "2026-12-18T16:01:00.000Z",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url.includes("/usage")) {
      return new Response(
        JSON.stringify({
          totalUsage: {
            inputTokens: 10,
            outputTokens: 5,
            cacheWriteTokens: 0,
            cacheReadTokens: 0,
            totalTokens: 15,
          },
          runs: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response("not found", { status: 404 });
  };

  const client = createCursorClient("test-key", fetchImpl, "https://api.cursor.com");
  const created = await client.createAgent({
    prompt: "Do the task",
    name: "Sort mail",
    repositoryUrl: "https://github.com/example/repo",
  });
  assert.equal(created.agent.id, "bc-new-1");
  assert.equal(created.run?.id, "run-new");
  assert.equal((posts[0]?.body as { repos: Array<{ url: string }> }).repos[0]?.url, "https://github.com/example/repo");

  const run = await client.createRun("bc-sara-1", "Follow up");
  assert.equal(run.id, "run-2");
  assert.equal((posts[1]?.body as { prompt: { text: string } }).prompt.text, "Follow up");

  const usage = await client.getUsage("bc-sara-1");
  assert.equal(usage.totalUsage.totalTokens, 15);
});
