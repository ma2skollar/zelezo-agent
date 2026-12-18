import assert from "node:assert/strict";
import test from "node:test";
import { describeEvent } from "./describe.ts";
import { taskId, userId } from "./ids.ts";
import { reduce } from "./reduce.ts";
import { initialRoom } from "./seed.ts";
import type { RoomEvent } from "./types.ts";

test("the Lindenhof seed has people and tasks without demo agents", () => {
  const state = initialRoom();
  assert.equal(state.project.client, "Hausverwaltung Lindenhof");
  assert.match(state.project.request, /shared mailbox/);
  assert.equal(state.people.find((person) => person.id === userId.lena)?.role, "pm");
  assert.equal(state.agents.length, 0);
  assert.equal(state.questions.length, 0);

  const tasks = Object.fromEntries(state.tasks.map((task) => [task.id, task]));
  assert.equal(tasks[taskId.connectMailbox]?.status, "done");
  assert.equal(tasks[taskId.connectMailbox]?.assigneeId, userId.lena);
  assert.equal(tasks[taskId.connectMailbox]?.agentId, null);
  assert.equal(tasks[taskId.sortMail]?.status, "in_progress");
  assert.equal(tasks[taskId.sortMail]?.assigneeId, userId.tom);
  assert.equal(tasks[taskId.sortMail]?.agentId, null);
  assert.equal(tasks[taskId.replyDrafts]?.assigneeId, userId.sara);
  assert.equal(tasks[taskId.replyDrafts]?.agentId, null);
  assert.equal(tasks[taskId.testMail]?.status, "up_next");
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
      actorId: userId.tom,
      agentId: "bc-tom-1",
      taskId: taskId.sortMail,
      body: `tick ${index}`,
    };
    state = reduce(state, event);
  }
  assert.equal(state.tasks.length, 4);
  assert.equal(state.events.length, 80);
  assert.equal(state.events.at(-1)?.body, "tick 99");
});
