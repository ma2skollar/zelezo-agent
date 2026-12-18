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
