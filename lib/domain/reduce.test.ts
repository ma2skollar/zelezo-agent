import assert from "node:assert/strict";
import test from "node:test";
import { describeEvent } from "./describe.ts";
import { agentRunStartedAt, formatDuration } from "./lookup.ts";
import { reduce } from "./reduce.ts";
import { initialRoom } from "./seed.ts";
import type { RoomEvent } from "./types.ts";

test("the Lindenhof seed has the four tasks and Sara's Grok Build question", () => {
  const state = initialRoom();
  assert.equal(state.project.client, "Hausverwaltung Lindenhof");
  assert.match(state.project.request, /shared mailbox/);
  assert.equal(state.people.find((person) => person.id === "lena")?.role, "pm");
  assert.equal(state.people.find((person) => person.id === "tom")?.role, "developer");
  assert.ok(state.agents.every((agent) => agent.runtime === "grok_build"));

  const tasks = Object.fromEntries(state.tasks.map((task) => [task.id, task]));
  assert.equal(tasks["connect-mailbox"]?.status, "done");
  assert.equal(tasks["connect-mailbox"]?.assigneeId, "lena");
  assert.equal(tasks["connect-mailbox"]?.agentId, "grok-lena");
  assert.equal(tasks["sort-mail"]?.title, "Sort incoming tenant emails");
  assert.equal(tasks["sort-mail"]?.status, "in_progress");
  assert.equal(tasks["sort-mail"]?.assigneeId, "tom");
  assert.equal(tasks["sort-mail"]?.agentId, "grok-tom");
  assert.equal(tasks["reply-drafts"]?.title, "Reply drafts from the knowledge base");
  assert.equal(tasks["reply-drafts"]?.status, "needs_input");
  assert.equal(tasks["reply-drafts"]?.assigneeId, "sara");
  assert.equal(tasks["reply-drafts"]?.agentId, "grok-sara");
  assert.equal(tasks["test-mail"]?.title, "Test with 50 real tenant emails");
  assert.equal(tasks["test-mail"]?.status, "up_next");
  assert.equal(tasks["test-mail"]?.assigneeId, "lena");
  assert.equal(tasks["test-mail"]?.agentId, null);

  const open = state.questions.find((question) => question.answer === null);
  assert.equal(open?.body, "Repair requests: write a reply draft, or only forward them to the caretaker?");
  assert.deepEqual(open?.choices, ["Write a reply draft", "Only forward to the caretaker"]);
  assert.equal(open?.personId, "sara");
  assert.equal(open?.agentId, "grok-sara");
  assert.match(describeEvent(state.events[0]!, state), /client sent the request/i);

  const sort = tasks["sort-mail"]!;
  const started = agentRunStartedAt(state.events, "grok-tom", sort);
  assert.equal(started, "2026-12-18T08:07:00.000Z");
  assert.equal(formatDuration(started, Date.parse("2026-12-18T08:09:05.000Z")), "2m 5s");
});

test("the activity log can drop old lines without dropping tasks", () => {
  let state = initialRoom();
  for (let index = 0; index < 100; index += 1) {
    const event: RoomEvent = {
      id: `tick-${index}`,
      type: "agent_update",
      at: "2026-12-18T10:00:00.000Z",
      projectId: state.project.id,
      actorId: "grok-tom",
      agentId: "grok-tom",
      taskId: "sort-mail",
      body: `tick ${index}`,
    };
    state = reduce(state, event);
  }
  assert.equal(state.tasks.length, 4);
  assert.equal(state.events.length, 80);
  assert.equal(state.events.at(-1)?.body, "tick 99");
  assert.equal(state.questions[0]?.body.includes("caretaker"), true);
});
