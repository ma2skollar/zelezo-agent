import assert from "node:assert/strict";
import test from "node:test";
import { taskId, userId } from "../lib/domain/ids.ts";
import type { RoomEvent, Task, Turn } from "../lib/domain/types.ts";
import {
  createDocumentDatabase,
  documentsFromRelational,
  mergeTask,
  pushLog,
  saveTaskList,
  sessionsFrom,
  toTask,
  type TaskDocument,
} from "./documents.ts";
import type { PendingQuestion, StoredCredential, StoredToken } from "./store.ts";

const task: Task = {
  id: taskId.sortMail,
  title: "Sort incoming tenant emails",
  assigneeId: userId.tom,
  assigneeIds: [userId.tom, userId.sara],
  agentId: null,
  status: "in_progress",
  projectId: "lindenhof",
  createdBy: userId.lena,
  createdAt: "2026-12-18T08:05:00.000Z",
  updatedAt: "2026-12-18T08:06:00.000Z",
};

test("a legacy task row without participants loads no sessions", () => {
  const legacy = { _id: "sort-mail", title: "Sort the mail", assigneeId: "tom", assigneeIds: ["tom"] } as unknown as TaskDocument;
  assert.deepEqual(sessionsFrom(legacy), []);
  const task = toTask(legacy);
  assert.equal(task.id, "sort-mail");
  assert.deepEqual(task.assigneeIds, ["tom"]);
  const merged = mergeTask(legacy, { ...task, status: "up_next", agentId: null, projectId: "project", createdBy: null, createdAt: "", updatedAt: "" });
  assert.deepEqual(merged.participants.map((participant) => participant.userId), ["tom"]);
});

test("a task document assigns user UUIDs and keeps an empty log for each of them", () => {
  const db = createDocumentDatabase();
  saveTaskList(db, [task]);
  const doc = db.tasks.get(task.id);
  assert.ok(doc);
  assert.equal(doc._id, taskId.sortMail);
  assert.deepEqual(doc.assigneeIds, [userId.tom, userId.sara]);
  assert.deepEqual(
    doc.participants.map((participant) => participant.userId),
    [userId.tom, userId.sara],
  );
  assert.deepEqual(
    doc.participants.map((participant) => participant.logs.length),
    [0, 0],
  );
});

test("updating the task keeps each user's logs on that same document", () => {
  const db = createDocumentDatabase();
  saveTaskList(db, [task]);
  const doc = db.tasks.get(task.id);
  assert.ok(doc);
  pushLog(doc, {
    sessionId: "session-tom",
    projectId: "lindenhof",
    taskId: task.id,
    personId: userId.tom,
    role: "user",
    content: "Sort the bounce mail.",
    toolName: null,
    toolCallId: null,
    toolArgs: null,
    toolResult: null,
    model: "grok-4.7",
    inputTokens: 3,
    outputTokens: null,
    createdAt: "2026-12-18T08:10:00.000Z",
  });
  saveTaskList(db, [{ ...task, title: "Renamed" }]);
  const next = db.tasks.get(task.id);
  assert.equal(next?.title, "Renamed");
  assert.equal(next?.participants.find((participant) => participant.userId === userId.tom)?.logs[0]?.content, "Sort the bounce mail.");
  assert.equal(next?.participants.find((participant) => participant.userId === userId.sara)?.logs.length, 0);
});

test("an older table-shaped snapshot folds into task documents keyed by UUID", () => {
  const turn: Turn = {
    id: "turn-1",
    sessionId: "session-1",
    projectId: "lindenhof",
    taskId: "sort-mail",
    personId: "tom",
    seq: 1,
    role: "assistant",
    content: "Filed three bounce threads.",
    toolName: null,
    toolCallId: null,
    toolArgs: null,
    toolResult: null,
    model: "grok-4.7",
    inputTokens: null,
    outputTokens: 4,
    createdAt: "2026-12-18T08:11:00.000Z",
  };
  const event: RoomEvent = {
    id: "evt-assign-sort",
    type: "task_assigned",
    at: "2026-12-18T08:06:00.000Z",
    projectId: "lindenhof",
    actorId: "lena",
    taskId: "sort-mail",
    personId: "tom",
    body: "Sort incoming tenant emails",
  };
  const question: PendingQuestion = {
    id: "question-1",
    projectId: "lindenhof",
    taskId: "task-c3a91e70-5b18-4d44-8f62-01e7b2c4d004",
    sessionId: null,
    personId: "sara",
    body: "Ship it?",
    choices: ["Yes", "No"],
    status: "open",
    answer: null,
    answeredBy: null,
    answeredAt: null,
  };
  const credential: StoredCredential = {
    id: "cred-1",
    ownerPersonId: "tom",
    provider: "openai",
    label: "Desk",
    defaultModel: "gpt-4.1-mini",
    baseUrl: null,
    projectId: null,
    createdAt: "2026-12-18T09:00:00.000Z",
    rotatedAt: null,
    encryptedApiKey: "cipher",
    keyNonce: "nonce",
    keyTag: "tag",
  };
  const token: StoredToken = {
    id: "token-1",
    personId: "sara",
    name: "Laptop",
    tokenHash: "hash",
    scopes: ["read"],
    activeTaskId: "sort-mail",
    createdAt: "2026-12-18T09:05:00.000Z",
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
  };
  const db = documentsFromRelational({
    people: [
      { id: "lena", name: "Lena", role: "pm", email: null, memberships: [{ projectId: "lindenhof", role: "pm" }] },
      { id: "tom", name: "Tom", role: "developer", email: null, memberships: [{ projectId: "lindenhof", role: "developer" }] },
    ],
    tasks: [{ ...task, id: "sort-mail", assigneeId: "tom", assigneeIds: ["tom"], createdBy: "lena" }],
    turns: [turn],
    sessions: [],
    events: [event],
    credentials: [credential],
    tokens: [token],
    questions: [question],
    project: {
      id: "lindenhof",
      name: "Email module",
      client: "Hausverwaltung Lindenhof",
      request: "Sort the mail.",
      createdAt: "2026-12-18T07:00:00.000Z",
    },
  });

  const stored = db.tasks.get(taskId.sortMail);
  assert.ok(stored);
  assert.deepEqual(stored.assigneeIds, [userId.tom]);
  assert.equal(stored.participants.find((participant) => participant.userId === userId.tom)?.logs[0]?.content, "Filed three bounce threads.");
  assert.equal(db.users.get(userId.lena)?.name, "Lena");
  assert.equal(db.users.get(userId.tom)?.credentials[0]?.label, "Desk");
  assert.equal(db.users.get(userId.sara)?.tokens[0]?.activeTaskId, taskId.sortMail);
  assert.equal(db.project?.events[0]?.personId, userId.tom);
  assert.equal(db.project?.events[0]?.actorId, userId.lena);
  const migratedQuestion = db.tasks.get(taskId.testMail)?.questions[0];
  assert.equal(migratedQuestion?.personId, userId.sara);
  assert.equal(migratedQuestion?.taskId, taskId.testMail);
  assert.equal(mergeTask(stored, { ...task, title: "Still here" }).participants[0]?.logs.length, 1);
});
