import assert from "node:assert/strict";
import test from "node:test";
import { taskId, userId } from "./ids.ts";
import type { AgentSession, LiveCursorAgent, Question, Task } from "./types.ts";
import { agentLeaves, combineSignals, leafSignal, liveRunSignal, personSignal, sessionIdsForLeaf, sessionSignal, taskSignal } from "./work.ts";

function task(patch: Partial<Task> = {}): Task {
  return {
    id: taskId.sortMail,
    title: "Sort incoming tenant emails",
    assigneeId: userId.tom,
    assigneeIds: [userId.tom],
    agentId: null,
    status: "in_progress",
    projectId: "lindenhof",
    createdBy: userId.lena,
    createdAt: "2026-12-18T08:00:00.000Z",
    updatedAt: "2026-12-18T08:00:00.000Z",
    ...patch,
  };
}

function session(patch: Partial<AgentSession> = {}): AgentSession {
  return {
    id: "sess-1",
    projectId: "lindenhof",
    taskId: taskId.sortMail,
    personId: userId.tom,
    agentId: "bc-tom-1",
    source: "in_app",
    provider: "openai",
    model: "gpt-4.1-mini",
    status: "running",
    startedAt: "2026-12-18T08:00:00.000Z",
    endedAt: null,
    lastActivityAt: "2026-12-18T08:01:00.000Z",
    ...patch,
  };
}

function agent(patch: Partial<LiveCursorAgent> = {}): LiveCursorAgent {
  return {
    id: "bc-tom-1",
    name: "Sort mail",
    status: "ACTIVE",
    url: "https://cursor.com/agents/bc-tom-1",
    createdAt: "2026-12-18T08:00:00.000Z",
    updatedAt: "2026-12-18T08:05:00.000Z",
    latestRunId: "run-1",
    runStatus: "RUNNING",
    runUpdatedAt: "2026-12-18T08:05:00.000Z",
    ownerId: userId.tom,
    ...patch,
  };
}

function question(patch: Partial<Question> = {}): Question {
  return {
    id: "q-1",
    taskId: taskId.sortMail,
    agentId: "bc-tom-1",
    personId: userId.tom,
    body: "Which folder?",
    choices: ["Rent", "Repair"],
    answer: null,
    answeredBy: null,
    sessionId: "sess-1",
    ...patch,
  };
}

test("a running session is working and a closed session is finished", () => {
  assert.equal(sessionSignal("running"), "working");
  assert.equal(sessionSignal("waiting_input"), "waiting");
  assert.equal(sessionSignal("done"), "finished");
  assert.equal(sessionSignal("error"), "error");
});

test("Cursor run status is the live finished signal", () => {
  assert.equal(liveRunSignal(agent({ runStatus: "RUNNING" })), "working");
  assert.equal(liveRunSignal(agent({ runStatus: "CREATING" })), "working");
  assert.equal(liveRunSignal(agent({ runStatus: "WAITING_FOR_BACKGROUND_WORK" })), "working");
  assert.equal(liveRunSignal(agent({ runStatus: "FINISHED", status: "ACTIVE" })), "finished");
  assert.equal(liveRunSignal(agent({ runStatus: "CANCELLED" })), "finished");
  assert.equal(liveRunSignal(agent({ runStatus: "ERROR" })), "error");
  assert.equal(liveRunSignal(agent({ runStatus: null, status: "IDLE" })), "idle");
  assert.equal(liveRunSignal(agent({ runStatus: null, status: "ACTIVE" })), "working");
});

test("an open question outranks a running agent", () => {
  const current = task({ agentId: "bc-tom-1" });
  assert.equal(taskSignal(current, [session()], [question()], [agent()]), "waiting");
  assert.equal(taskSignal(current, [session()], [question({ answer: "Rent", answeredBy: userId.lena })], [agent()]), "working");
});

test("a finished run stays finished until something is working again", () => {
  const current = task({ agentId: "bc-tom-1", status: "in_progress" });
  assert.equal(
    taskSignal(current, [session({ status: "done", endedAt: "2026-12-18T09:00:00.000Z" })], [], [agent({ runStatus: "FINISHED" })]),
    "finished",
  );
  assert.equal(combineSignals(["finished", "idle"]), "finished");
  assert.equal(combineSignals(["finished", "working"]), "working");
});

test("a done task with no model run is finished, and needs input waits", () => {
  assert.equal(taskSignal(task({ status: "done", agentId: null }), [], [], []), "finished");
  assert.equal(taskSignal(task({ status: "needs_input" }), [], [], []), "waiting");
  assert.equal(taskSignal(task({ status: "in_progress" }), [], [], []), "idle");
});

test("developer tiles follow that person's agents on the task", () => {
  const current = task({ assigneeIds: [userId.tom, userId.sara], agentId: "bc-sara-1" });
  const sara = agent({ id: "bc-sara-1", name: "Replies", ownerId: userId.sara, runStatus: "FINISHED" });
  const leaves = agentLeaves(current, userId.sara, [], [sara, agent()]);
  assert.equal(leaves.length, 1);
  assert.equal(leaves[0]?.name, "Replies");
  assert.equal(personSignal(current, userId.sara, [], [], [sara]), "finished");
  assert.equal(personSignal(current, userId.tom, [session({ status: "waiting_input" })], [], [agent()]), "waiting");
  assert.equal(leafSignal(leaves[0]!, current.id, [], []), "finished");
});

test("an agent tile's log is the sessions bound to that agent", () => {
  const current = task({ agentId: "bc-tom-1" });
  const own = session({ id: "sess-own", agentId: "bc-tom-1" });
  const otherTask = session({ id: "sess-other-task", taskId: taskId.replyDrafts, agentId: "bc-tom-1" });
  const otherAgent = session({ id: "sess-other-agent", agentId: "bc-sara-1" });
  const plain = session({ id: "sess-plain", agentId: null, provider: "xai", model: "grok" });
  const sessions = [own, otherTask, otherAgent, plain];
  const leaves = agentLeaves(current, userId.tom, sessions, [agent()]);
  const liveLeaf = leaves.find((leaf) => leaf.kind === "live");
  const plainLeaf = leaves.find((leaf) => leaf.kind === "session" && leaf.session.id === "sess-plain");
  assert.ok(liveLeaf);
  assert.deepEqual(sessionIdsForLeaf(liveLeaf, current.id, sessions), ["sess-own"]);
  assert.ok(plainLeaf);
  assert.deepEqual(sessionIdsForLeaf(plainLeaf, current.id, sessions), ["sess-plain"]);
});
