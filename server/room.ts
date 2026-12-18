import { randomUUID } from "node:crypto";
import { canAnswerQuestion, canAssign, canCreateTasks } from "../lib/domain/lookup.ts";
import type { ClientMessage } from "../lib/domain/protocol.ts";
import { activityFrom, reduce } from "../lib/domain/reduce.ts";
import { initialRoom } from "../lib/domain/seed.ts";
import type { LiveCursorAgent, RoomEvent, RoomState, Snapshot, TaskStatus } from "../lib/domain/types.ts";
import { createBridges } from "./bridges/index.ts";
import { liveSchedule } from "./bridges/schedule.ts";
import type { AgentBridge, BridgeContext, Schedule } from "./bridges/types.ts";
import { createCursorClient, mergeLiveAgents, pullLiveAgents, type CursorClient } from "./cursor/client.ts";

export type BoardRecord = {
  revision: number;
  state: RoomState;
  activity: Record<string, string>;
  seen: Record<string, number>;
  cursorOwners: Record<string, string>;
};

type Result = { ok: true } | { ok: false; message: string };

type RoomOptions = {
  autostart?: boolean;
  schedule?: Schedule;
  env?: { XAI_API_KEY?: string; CLOUD_AGENTS_API_KEY?: string };
  bridges?: Record<string, AgentBridge>;
  now?: () => string;
  cursorClient?: CursorClient | null;
  cursorPollMs?: number;
};

export function createRoom(options: RoomOptions = {}) {
  const schedule = options.schedule ?? liveSchedule;
  const bridges =
    options.bridges ??
    createBridges({ XAI_API_KEY: options.env?.XAI_API_KEY ?? process.env.XAI_API_KEY }, schedule);
  const now = options.now ?? (() => new Date().toISOString());
  const sharedApiKey = options.env?.CLOUD_AGENTS_API_KEY ?? process.env.CLOUD_AGENTS_API_KEY;
  /** Optional shared/team key (agents stay unclaimed until PM assigns). Injected client is treated as shared. */
  const sharedCursorClient: CursorClient | null =
    options.cursorClient === undefined
      ? sharedApiKey
        ? createCursorClient(sharedApiKey)
        : null
      : options.cursorClient;
  /** Per-developer Cursor API keys — never included in snapshots or board sync. */
  const personCursorKeys = new Map<string, string>();
  let state = initialRoom();
  const activity = activityFrom(state);
  const seats = new Map<string, string>();
  const remoteSeen: Record<string, number> = {};
  const cursorOwners: Record<string, string> = {};
  let liveAgents: LiveCursorAgent[] = [];
  let cursorLastError: string | null = null;
  let cursorLastSyncedAt: string | null = null;
  let cursorPollTimer: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<(snapshot: Snapshot) => void>();
  let depth = 0;
  let started = false;

  function hasCursorSources(): boolean {
    return Boolean(sharedCursorClient) || personCursorKeys.size > 0;
  }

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
      liveAgents: liveAgents.map((agent) => ({
        ...agent,
        ownerId: cursorOwners[agent.id] ?? agent.ownerId,
      })),
      cursorSync: {
        configured: hasCursorSources(),
        connectedPersonIds: [...personCursorKeys.keys()],
        lastError: cursorLastError,
        lastSyncedAt: cursorLastSyncedAt,
      },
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

  function createTask(actorId: string, title: string): Result {
    const actor = state.people.find((person) => person.id === actorId);
    if (!canCreateTasks(actor?.role)) {
      return { ok: false, message: "Only the project manager can add tasks." };
    }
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
    if (!state.people.some((person) => person.id === assigneeId)) {
      return { ok: false, message: "That person is not on this project." };
    }
    if (agentId && !bridges[agentId]) return { ok: false, message: "That agent is not on this project." };
    const actor = state.people.find((person) => person.id === actorId);
    if (!canAssign(actor, assigneeId, agentId, state.agents)) {
      return {
        ok: false,
        message: "Developers can only assign themselves and their own Grok Build agent.",
      };
    }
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
    const actor = state.people.find((person) => person.id === actorId);
    if (!canAnswerQuestion(actor, question.personId)) {
      return { ok: false, message: "Only the project manager or the person asked can answer." };
    }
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

  function claimAgent(actorId: string, cursorAgentId: string, ownerId: string | null): Result {
    const actor = state.people.find((person) => person.id === actorId);
    if (!actor) return { ok: false, message: "Unknown seat." };
    const live = liveAgents.find((agent) => agent.id === cursorAgentId);
    if (!live && hasCursorSources()) {
      return { ok: false, message: "That Cursor agent is not in the live list yet. Wait for the next sync." };
    }
    if (!live && !hasCursorSources()) {
      return { ok: false, message: "Connect a Cursor API key first." };
    }
    if (ownerId === null) {
      if (actor.role === "developer" && cursorOwners[cursorAgentId] !== actor.id) {
        return { ok: false, message: "Developers can only unclaim their own agents." };
      }
      if (actor.role !== "admin" && actor.role !== "pm" && cursorOwners[cursorAgentId] !== actor.id) {
        return { ok: false, message: "Only the project manager can unclaim that agent." };
      }
      delete cursorOwners[cursorAgentId];
      emit();
      return { ok: true };
    }
    if (!state.people.some((person) => person.id === ownerId)) {
      return { ok: false, message: "That person is not on this project." };
    }
    if (actor.role === "developer" && ownerId !== actor.id) {
      return { ok: false, message: "Developers can only claim agents for themselves." };
    }
    if (actor.role !== "admin" && actor.role !== "pm" && actor.role !== "developer") {
      return { ok: false, message: "You cannot claim agents." };
    }
    cursorOwners[cursorAgentId] = ownerId;
    emit();
    return { ok: true };
  }

  function connectCursor(actorId: string, apiKey: string): Result {
    if (!state.people.some((person) => person.id === actorId)) {
      return { ok: false, message: "Unknown seat." };
    }
    personCursorKeys.set(actorId, apiKey);
    emit();
    startCursorPoll();
    void syncCursor();
    return { ok: true };
  }

  function disconnectCursor(actorId: string): Result {
    if (!personCursorKeys.delete(actorId)) {
      return { ok: false, message: "No Cursor key connected for this seat." };
    }
    emit();
    void syncCursor();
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
      case "claim_agent":
        return claimAgent(actor, message.cursorAgentId, message.ownerId);
      case "connect_cursor":
        return connectCursor(actor, message.apiKey);
      case "disconnect_cursor":
        return disconnectCursor(actor);
      default: {
        const unreachable: never = message;
        return unreachable;
      }
    }
  }

  async function syncCursor(): Promise<void> {
    if (!hasCursorSources()) {
      liveAgents = [];
      cursorLastError = null;
      emit();
      return;
    }
    const batches: LiveCursorAgent[][] = [];
    const errors: string[] = [];
    for (const [personId, key] of personCursorKeys) {
      try {
        const client = createCursorClient(key);
        batches.push(await pullLiveAgents(client, cursorOwners, personId));
      } catch (error) {
        const who = state.people.find((person) => person.id === personId)?.name ?? personId;
        errors.push(`${who}: ${error instanceof Error ? error.message : "sync failed"}`);
      }
    }
    if (sharedCursorClient) {
      try {
        batches.push(await pullLiveAgents(sharedCursorClient, cursorOwners, null));
      } catch (error) {
        errors.push(`shared: ${error instanceof Error ? error.message : "sync failed"}`);
      }
    }
    liveAgents = mergeLiveAgents(batches);
    cursorLastError = errors.length > 0 ? errors.join(" · ") : null;
    cursorLastSyncedAt = now();
    emit();
  }

  function startCursorPoll(): void {
    if (cursorPollTimer || !hasCursorSources()) return;
    const ms = options.cursorPollMs ?? 8_000;
    void syncCursor();
    cursorPollTimer = setInterval(() => {
      void syncCursor();
    }, ms);
    if (typeof cursorPollTimer === "object" && "unref" in cursorPollTimer) {
      cursorPollTimer.unref();
    }
  }

  function start(): void {
    if (started) return;
    started = true;
    for (const bridge of Object.values(bridges)) bridge.start(ctx);
    startCursorPoll();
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
      cursorOwners: { ...cursorOwners },
    };
  }

  function replaceBoard(
    nextState: RoomState,
    nextActivity: Record<string, string>,
    seen: Record<string, number>,
    nextOwners?: Record<string, string>,
  ): void {
    state = structuredClone(nextState);
    for (const key of Object.keys(activity)) delete activity[key];
    Object.assign(activity, nextActivity);
    for (const key of Object.keys(remoteSeen)) delete remoteSeen[key];
    Object.assign(remoteSeen, seen);
    if (nextOwners) {
      for (const key of Object.keys(cursorOwners)) delete cursorOwners[key];
      Object.assign(cursorOwners, nextOwners);
    }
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
    syncCursor,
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
