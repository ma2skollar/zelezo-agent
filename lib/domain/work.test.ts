import assert from "node:assert/strict";
import test from "node:test";
import { taskId, userId } from "./ids.ts";
import type { AgentSession, LiveCursorAgent, Question, Task } from "./types.ts";
import type { RoomEvent, Turn } from "./types.ts";
import { agentLeaves, agentLogLines, combineSignals, leafSignal, liveRunSignal, personSignal, sessionSignal, taskSignal } from "./work.ts";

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

test("an agent log prefers the Cursor conversation, then turns, then events", () => {
  const turn = {
    id: "turn-1",
    sessionId: "session-1",
    projectId: "lindenhof",
    taskId: taskId.replyDrafts,
    personId: userId.sara,
    seq: 1,
    role: "assistant",
    content: "Drafted the rent reply.",
    toolName: null,
    toolCallId: null,
    toolArgs: null,
    toolResult: null,
    model: "grok",
    inputTokens: null,
    outputTokens: null,
    createdAt: "2026-12-18T09:00:00.000Z",
  } satisfies Turn;
  const event = {
    id: "evt-1",
    type: "agent_update",
    at: "2026-12-18T09:01:00.000Z",
    projectId: "lindenhof",
    actorId: userId.sara,
    body: "Still writing.",
    taskId: taskId.replyDrafts,
  } satisfies RoomEvent;
  const conversation = agentLogLines(
    [
      { id: "m1", type: "user_message", text: "Draft the rent reply" },
      { id: "m2", type: "assistant_message", text: "Here is the draft." },
    ],
    [turn],
    [event],
  );
  assert.deepEqual(
    conversation.map((line) => line.role),
    ["User", "Agent"],
  );
  assert.equal(agentLogLines([], [turn], [event])[0]?.text, "Drafted the rent reply.");
  assert.equal(agentLogLines([], [], [event])[0]?.text, "Still writing.");
  assert.deepEqual(agentLogLines([{ id: "m", type: "note", text: "   " }], [], []), []);
});
