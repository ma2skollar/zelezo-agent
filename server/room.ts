import { randomUUID } from "node:crypto";
import { canManage, canSteerTask } from "../lib/domain/access.ts";
import type { ClientMessage } from "../lib/domain/protocol.ts";
import { activityFrom, reduce } from "../lib/domain/reduce.ts";
import { initialRoom } from "../lib/domain/seed.ts";
import type { RoomEvent, RoomState, Snapshot, TaskStatus } from "../lib/domain/types.ts";
import { createBridges } from "./bridges/index.ts";
import { liveSchedule } from "./bridges/schedule.ts";
import type { AgentBridge, BridgeContext, Schedule } from "./bridges/types.ts";

export type BoardRecord = {
  revision: number;
  state: RoomState;
  activity: Record<string, string>;
  seen: Record<string, number>;
};

type Result = { ok: true } | { ok: false; message: string };

type RoomOptions = {
  autostart?: boolean;
  schedule?: Schedule;
  env?: { XAI_API_KEY?: string };
  bridges?: Record<string, AgentBridge>;
  now?: () => string;
};

export function createRoom(options: RoomOptions = {}) {
  const schedule = options.schedule ?? liveSchedule;
  const bridges =
    options.bridges ??
    createBridges({ XAI_API_KEY: options.env?.XAI_API_KEY ?? process.env.XAI_API_KEY }, schedule);
  const now = options.now ?? (() => new Date().toISOString());
  let state = initialRoom();
  const activity = activityFrom(state);
  const seats = new Map<string, string>();
  const remoteSeen: Record<string, number> = {};
  const listeners = new Set<(snapshot: Snapshot) => void>();
  let depth = 0;
  let started = false;

  function snapshot(): Snapshot {
    const online = new Set(seats.values());
    const nowMs = Date.now();
    for (const [personId, seenAt] of Object.entries(remoteSeen)) {
      if (nowMs - seenAt < 20_000) online.add(personId);
    }
    return {
      ...state,
      activity: { ...activity },
      presence: state.people.map((person) => ({ personId: person.id, online: online.has(person.id) })),
    };
  }

  function emit(): void {
    if (depth > 0) return;
    const next = snapshot();
    for (const listener of listeners) listener(next);
  }

  function batch(run: () => void): void {
    depth += 1;
    try {
      run();
    } finally {
      depth -= 1;
      if (depth === 0) emit();
    }
  }

  function push(event: RoomEvent): void {
    state = reduce(state, event);
    if ((event.type === "agent_update" || event.type === "question") && event.agentId) {
      activity[event.agentId] = event.body;
    }
    emit();
  }

  const ctx: BridgeContext = {
    state: () => state,
    setStatus(taskId: string, status: TaskStatus, actorId: string, body: string) {
      const task = state.tasks.find((item) => item.id === taskId);
      if (!task || task.status === status) return;
      push({
        id: randomUUID(),
        type: "status_changed",
        at: now(),
        projectId: state.project.id,
        actorId,
        taskId,
        status,
        body,
      });
    },
    setActivity(agentId: string, text: string) {
      activity[agentId] = text;
      emit();
    },
    recordUpdate(agentId: string, taskId: string, body: string) {
      push({
        id: randomUUID(),
        type: "agent_update",
        at: now(),
        projectId: state.project.id,
        actorId: agentId,
        agentId,
        taskId,
        body,
        tokens: 800,
      });
    },
    ask(input) {
      push({
        id: randomUUID(),
        type: "question",
        at: now(),
        projectId: state.project.id,
        actorId: input.agentId,
        agentId: input.agentId,
        taskId: input.taskId,
        personId: input.personId,
        body: input.body,
        choices: input.choices,
      });
    },
  };

  function seat(socketId: string): Result | string {
    const personId = seats.get(socketId);
    if (!personId) return { ok: false, message: "Pick a seat before you change the room." };
    return personId;
  }

  function join(socketId: string, personId: string): Result {
    if (!state.people.some((person) => person.id === personId)) {
      return { ok: false, message: "That seat is not on this project." };
    }
    const previous = seats.get(socketId);
    seats.set(socketId, personId);
    remoteSeen[personId] = Date.now();
    if (previous && previous !== personId && ![...seats.values()].includes(previous)) delete remoteSeen[previous];
    emit();
    return { ok: true };
  }

  function leave(socketId: string): void {
    const personId = seats.get(socketId);
    if (!seats.delete(socketId)) return;
    if (personId && ![...seats.values()].includes(personId)) delete remoteSeen[personId];
    emit();
  }

  function actor(actorId: string) {
    return state.people.find((person) => person.id === actorId);
  }

  function requireManager(actorId: string): Result | null {
    if (canManage(actor(actorId))) return null;
    return { ok: false, message: "A project manager adds and triages work." };
  }

  function createTask(actorId: string, title: string): Result {
    const denied = requireManager(actorId);
    if (denied) return denied;
    const clean = title.trim();
    if (!clean) return { ok: false, message: "Give the task a title." };
    const taskId = `task-${randomUUID()}`;
    push({
      id: randomUUID(),
      type: "task_created",
      at: now(),
      projectId: state.project.id,
      actorId,
      taskId,
      body: clean,
      status: "up_next",
    });
    return { ok: true };
  }

  function assign(actorId: string, taskId: string, assigneeId: string, agentId: string | null): Result {
    const task = state.tasks.find((item) => item.id === taskId);
    if (!task) return { ok: false, message: "That task is not on the board." };
    if (task.status === "done") return { ok: false, message: "That task is already done." };
    if (!canSteerTask(actor(actorId), task)) return { ok: false, message: "You steer your own cards." };
    if (!state.people.some((person) => person.id === assigneeId)) {
      return { ok: false, message: "That person is not on this project." };
    }
    if (agentId && !bridges[agentId]) return { ok: false, message: "That agent is not on this project." };
    batch(() => {
      push({
        id: randomUUID(),
        type: "task_assigned",
        at: now(),
        projectId: state.project.id,
        actorId,
        taskId,
        personId: assigneeId,
        agentId,
        body: task.title,
      });
      const starting = Boolean(agentId) && task.status === "up_next";
      if (agentId && starting) ctx.setStatus(taskId, "in_progress", agentId, "Picked up the task.");
      if (agentId && (starting || task.status === "in_progress")) {
        const updated = state.tasks.find((item) => item.id === taskId);
        if (updated && updated.status !== "needs_input") bridges[agentId]?.onAssigned(ctx, updated);
      }
    });
    return { ok: true };
  }

  function answer(actorId: string, questionId: string, text: string): Result {
    const question = state.questions.find((item) => item.id === questionId);
    if (!question) return { ok: false, message: "That question is not in the room." };
    if (question.answer) return { ok: false, message: "That question already has an answer." };
    const clean = text.trim();
    if (!clean) return { ok: false, message: "Write an answer first." };
    batch(() => {
      push({
        id: randomUUID(),
        type: "answer",
        at: now(),
        projectId: state.project.id,
        actorId,
        personId: actorId,
        questionId,
        taskId: question.taskId,
        agentId: question.agentId,
        body: clean,
      });
      bridges[question.agentId]?.onAnswer(ctx, question, clean);
    });
    return { ok: true };
  }

  function createFromEmail(actorId: string, emailId: string): Result {
    const denied = requireManager(actorId);
    if (denied) return denied;
    const email = state.emails.find((item) => item.id === emailId);
    if (!email) return { ok: false, message: "That email is not in the project inbox." };
    if (state.emails.some((item) => item.threadId === email.threadId && item.taskId)) {
      return { ok: false, message: "That thread is already on a task." };
    }
    const title = email.subject.replace(/^re:\s*/i, "").trim().slice(0, 120);
    const taskId = `task-${randomUUID()}`;
    batch(() => {
      push({
        id: randomUUID(),
        type: "task_created",
        at: now(),
        projectId: state.project.id,
        actorId,
        taskId,
        personId: email.hintAssigneeId ?? undefined,
        body: title,
        status: "up_next",
      });
      push({
        id: randomUUID(),
        type: "email_linked",
        at: now(),
        projectId: state.project.id,
        actorId,
        emailId,
        taskId,
        body: email.subject,
      });
    });
    return { ok: true };
  }

  function linkEmail(actorId: string, emailId: string, taskId: string): Result {
    const denied = requireManager(actorId);
    if (denied) return denied;
    const email = state.emails.find((item) => item.id === emailId);
    if (!email) return { ok: false, message: "That email is not in the project inbox." };
    if (!state.tasks.some((task) => task.id === taskId)) return { ok: false, message: "That task is not on the board." };
    push({
      id: randomUUID(),
      type: "email_linked",
      at: now(),
      projectId: state.project.id,
      actorId,
      emailId,
      taskId,
      body: email.subject,
    });
    return { ok: true };
  }

  function triageEmail(actorId: string, emailId: string, triage: "feedback" | "bug" | "change" | "question" | "fyi"): Result {
    const denied = requireManager(actorId);
    if (denied) return denied;
    const email = state.emails.find((item) => item.id === emailId);
    if (!email) return { ok: false, message: "That email is not in the project inbox." };
    push({
      id: randomUUID(),
      type: "email_triaged",
      at: now(),
      projectId: state.project.id,
      actorId,
      emailId,
      triage,
      body: email.subject,
    });
    return { ok: true };
  }

  function handle(socketId: string, message: ClientMessage): Result {
    if (message.type === "join") return join(socketId, message.personId);
    const actor = seat(socketId);
    if (typeof actor !== "string") return actor;
    switch (message.type) {
      case "create_task":
        return createTask(actor, message.title);
      case "assign":
        return assign(actor, message.taskId, message.assigneeId, message.agentId);
      case "answer":
        return answer(actor, message.questionId, message.text);
      case "create_from_email":
        return createFromEmail(actor, message.emailId);
      case "link_email":
        return linkEmail(actor, message.emailId, message.taskId);
      case "triage_email":
        return triageEmail(actor, message.emailId, message.triage);
      default: {
        const unreachable: never = message;
        return unreachable;
      }
    }
  }

  function start(): void {
    if (started) return;
    started = true;
    for (const bridge of Object.values(bridges)) bridge.start(ctx);
  }

  function boardRecord(revision: number): BoardRecord {
    const nowMs = Date.now();
    for (const personId of seats.values()) remoteSeen[personId] = nowMs;
    for (const [personId, seenAt] of Object.entries(remoteSeen)) {
      if (nowMs - seenAt >= 20_000) delete remoteSeen[personId];
    }
    return {
      revision,
      state: structuredClone(state),
      activity: { ...activity },
      seen: { ...remoteSeen },
    };
  }

  function replaceBoard(nextState: RoomState, nextActivity: Record<string, string>, seen: Record<string, number>): void {
    state = structuredClone(nextState);
    for (const key of Object.keys(activity)) delete activity[key];
    Object.assign(activity, nextActivity);
    for (const key of Object.keys(remoteSeen)) delete remoteSeen[key];
    Object.assign(remoteSeen, seen);
    emit();
  }

  function touch(): void {
    if (seats.size === 0) return;
    const nowMs = Date.now();
    for (const personId of seats.values()) remoteSeen[personId] = nowMs;
    emit();
  }

  if (options.autostart !== false) start();

  return {
    snapshot,
    subscribe(listener: (snapshot: Snapshot) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    handle,
    leave,
    start,
    boardRecord,
    replaceBoard,
    touch,
    hasSeat() {
      return seats.size > 0;
    },
    get state(): RoomState {
      return state;
    },
  };
}

export type Room = ReturnType<typeof createRoom>;
