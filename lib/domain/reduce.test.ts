import assert from "node:assert/strict";
import test from "node:test";
import { describeEvent } from "./describe.ts";
import { reduce } from "./reduce.ts";
import { initialRoom } from "./seed.ts";
import type { RoomEvent } from "./types.ts";

test("the Lindenhof seed has the board, the inbox, and Sara's Grok Build question", () => {
  const state = initialRoom();
  assert.equal(state.project.client, "Hausverwaltung Lindenhof");
  assert.match(state.project.request, /shared mailbox/);
  assert.equal(state.people.find((person) => person.id === "lena")?.role, "pm");
  assert.equal(state.people.find((person) => person.id === "ira")?.role, "admin");
  assert.equal(state.agents.every((agent) => agent.name === "Grok Build"), true);
  const tasks = Object.fromEntries(state.tasks.map((task) => [task.id, task]));
  assert.equal(tasks["connect-mailbox"]?.status, "done");
  assert.equal(tasks["connect-mailbox"]?.assigneeId, "lena");
  assert.equal(tasks["connect-mailbox"]?.agentId, "lena-grok");
  assert.equal(tasks["sort-mail"]?.title, "Sort incoming tenant emails");
  assert.equal(tasks["sort-mail"]?.status, "in_progress");
  assert.equal(tasks["sort-mail"]?.assigneeId, "tom");
  assert.equal(tasks["sort-mail"]?.agentId, "tom-grok");
  assert.equal(tasks["reply-drafts"]?.title, "Reply drafts from the knowledge base");
  assert.equal(tasks["reply-drafts"]?.status, "needs_input");
  assert.equal(tasks["reply-drafts"]?.assigneeId, "sara");
  assert.equal(tasks["reply-drafts"]?.agentId, "sara-grok");
  assert.equal(tasks["test-mail"]?.title, "Test with 50 real tenant emails");
  assert.equal(tasks["test-mail"]?.status, "up_next");
  assert.equal(tasks["test-mail"]?.assigneeId, "lena");
  assert.equal(tasks["test-mail"]?.agentId, null);

  const open = state.questions.find((question) => question.answer === null);
  assert.equal(open?.body, "Repair requests: write a reply draft, or only forward them to the caretaker?");
  assert.deepEqual(open?.choices, ["Write a reply draft", "Only forward to the caretaker"]);
  assert.equal(open?.personId, "sara");
  assert.equal(open?.agentId, "sara-grok");
  const heat = state.emails.filter((email) => email.threadId === "heat");
  assert.equal(heat.length, 2);
  assert.equal(heat.every((email) => email.taskId === null), true);
  assert.equal(new Set(heat.map((email) => email.mailboxId)).size, 2);
  assert.equal(state.emails.find((email) => email.id === "repair-mail")?.taskId, "reply-drafts");
  assert.match(describeEvent(state.events[0]!, state), /client sent the request/i);
});

test("the activity log can drop old lines without dropping tasks", () => {
  let state = initialRoom();
  for (let index = 0; index < 100; index += 1) {
    const event: RoomEvent = {
      id: `tick-${index}`,
      type: "agent_update",
      at: "2026-12-18T10:00:00.000Z",
      projectId: state.project.id,
      actorId: "tom-grok",
      agentId: "tom-grok",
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
