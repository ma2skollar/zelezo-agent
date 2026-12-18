import assert from "node:assert/strict";
import test from "node:test";
import { reduce } from "./reduce.ts";
import { initialRoom } from "./seed.ts";
import type { RoomEvent } from "./types.ts";

test("the Lindenhof board starts with tasks and an empty activity log", () => {
  const state = initialRoom();
  assert.equal(state.project.client, "Hausverwaltung Lindenhof");
  assert.match(state.project.request, /shared mailbox/);
  assert.equal(state.people.find((person) => person.id === "lena")?.role, "pm");
  assert.equal(state.agents.length, 0);
  assert.equal(state.events.length, 0);
  assert.equal(state.questions.length, 0);
  assert.ok(state.mailboxes.length >= 5);
  assert.ok(state.emails.some((email) => email.threadId === "heat"));

  const tasks = Object.fromEntries(state.tasks.map((task) => [task.id, task]));
  assert.equal(tasks["connect-mailbox"]?.status, "done");
  assert.equal(tasks["connect-mailbox"]?.assigneeId, "lena");
  assert.equal(tasks["sort-mail"]?.status, "in_progress");
  assert.equal(tasks["reply-drafts"]?.assigneeId, "sara");
  assert.equal(tasks["test-mail"]?.status, "up_next");
});

test("linking a thread attaches every address copy to the same task", () => {
  let state = initialRoom();
  const event: RoomEvent = {
    id: "link-heat",
    type: "email_linked",
    at: "2026-12-18T10:00:00.000Z",
    projectId: state.project.id,
    actorId: "lena",
    emailId: "heat-1",
    taskId: "sort-mail",
    body: "heating",
  };
  state = reduce(state, event);
  const heat = state.emails.filter((email) => email.threadId === "heat");
  assert.equal(heat.length, 2);
  assert.ok(heat.every((email) => email.taskId === "sort-mail"));
  assert.equal(state.events.length, 1);
});

test("the activity log can drop old lines without dropping tasks", () => {
  let state = initialRoom();
  for (let index = 0; index < 100; index += 1) {
    const event: RoomEvent = {
      id: `tick-${index}`,
      type: "agent_update",
      at: "2026-12-18T10:00:00.000Z",
      projectId: state.project.id,
      actorId: "tom",
      agentId: "bc-tom-1",
      taskId: "sort-mail",
      body: `tick ${index}`,
    };
    state = reduce(state, event);
  }
  assert.equal(state.tasks.length, 4);
  assert.equal(state.events.length, 80);
  assert.equal(state.events.at(-1)?.body, "tick 99");
});
