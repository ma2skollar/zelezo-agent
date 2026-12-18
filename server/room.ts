import { randomUUID } from "node:crypto";
import { canAnswerQuestion, canAssign, canCreateTasks, NEW_CURSOR_AGENT } from "../lib/domain/lookup.ts";
import { runIsBusy } from "../lib/domain/work.ts";
import type { ClientMessage } from "../lib/domain/protocol.ts";
import { providerById, providerLabel } from "../lib/domain/providers.ts";
import { activityFrom, emptyRoom, reduce } from "../lib/domain/reduce.ts";
import { initialRoom } from "../lib/domain/seed.ts";
import type {
  AgentSession,
  CredentialView,
  CursorAccountBudget,
  CursorKeyStatus,
  LiveCursorAgent,
  Person,
  RoomEvent,
  RoomState,
  SessionSource,
  Snapshot,
  Task,
  TaskStatus,
  TokenScope,
  TokenView,
  TurnRole,
} from "../lib/domain/types.ts";
import { createBridges } from "./bridges/index.ts";
import { completeWithGrok } from "./bridges/grok.ts";
import { parseGrokReport } from "./bridges/parse.ts";
import { cloudPromptFor, promptFor } from "./bridges/prompt.ts";
import { completeWithProvider } from "./bridges/providers.ts";
import { runWithSdkTools } from "./bridges/sdk.ts";
import type { AgentBridge, BridgeContext, Schedule } from "./bridges/types.ts";
import {
  addTokenUsage,
  createCursorClient,
  emptyTokenUsage,
  mergeLiveAgents,
  pullLiveAgents,
  type CursorAccountMoney,
  type CursorClient,
  type CursorTokenUsage,
} from "./cursor/client.ts";
import { turnsFromMessages, type CapturedTool, type ChatMessage } from "./llm-proxy.ts";
import { hashToken, mintRawToken, openSecret, resolveSecret, sealSecret, type SealedSecret } from "./secrets.ts";
import { createMemoryStore, type RoomStore, type StoredCredential, type StoredToken } from "./store.ts";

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
  env?: {
    XAI_API_KEY?: string;
    ZELEZO_SECRET_KEY?: string;
    CLOUD_AGENTS_API_KEY?: string;
    [key: string]: string | undefined;
  };
  bridges?: Record<string, AgentBridge>;
  now?: () => string;
  store?: RoomStore;
  replay?: RoomEvent[];
  sessions?: AgentSession[];
  credentials?: StoredCredential[];
  tokens?: StoredToken[];
  cursorKeys?: Array<{ personId: string; apiKey: string }>;
  cursorClaims?: Record<string, string>;
  secret?: string;
  cursorClient?: CursorClient | null;
  cursorPollMs?: number;
  /** How often to re-read Cursor account usage when the agent list has not changed. */
  usagePollMs?: number;
  initial?: RoomState;
};

type OpenSession = {
  taskId: string;
  personId: string;
  agentId: string | null;
  source: SessionSource;
  provider: string;
  model: string;
};

function unique(ids: string[]): string[] {
  return [...new Set(ids.filter(Boolean))];
}

function credentialView(credential: StoredCredential): CredentialView {
  return {
    id: credential.id,
    ownerPersonId: credential.ownerPersonId,
    provider: credential.provider,
    label: credential.label,
    defaultModel: credential.defaultModel,
    baseUrl: credential.baseUrl,
  };
}

function tokenView(token: StoredToken): TokenView {
  return {
    id: token.id,
    personId: token.personId,
    name: token.name,
    scopes: [...token.scopes],
    activeTaskId: token.activeTaskId,
    revoked: Boolean(token.revokedAt),
  };
}

export function createRoom(options: RoomOptions = {}) {
  const bridges = options.bridges ?? createBridges();
  const now = options.now ?? (() => new Date().toISOString());
  const store = options.store ?? createMemoryStore();
  const secret = options.secret ?? resolveSecret(options.env?.ZELEZO_SECRET_KEY ?? process.env.ZELEZO_SECRET_KEY);
  const sharedApiKey = options.env?.CLOUD_AGENTS_API_KEY ?? process.env.CLOUD_AGENTS_API_KEY;
  /** Optional shared/team key (agents stay unclaimed until PM assigns). Injected client is treated as shared. */
  const sharedCursorClient: CursorClient | null =
    options.cursorClient === undefined
      ? sharedApiKey
        ? createCursorClient(sharedApiKey)
        : null
      : options.cursorClient;
  /** Per-developer Cursor API keys. Plaintext stays in this process; the sealed copy is on the user document. */
  const personCursorKeys = new Map<string, string>((options.cursorKeys ?? []).map((item) => [item.personId, item.apiKey]));
  const keyHealth = new Map<string, Pick<CursorKeyStatus, "state" | "detail">>();
  const base = options.initial ?? (options.replay ? emptyRoom() : initialRoom());
  let state = options.replay?.length ? options.replay.reduce(reduce, base) : structuredClone(base);
  const activity = activityFrom(state);
  const seats = new Map<string, string>();
  const remoteSeen: Record<string, number> = {};
  const cursorOwners: Record<string, string> = { ...(options.cursorClaims ?? {}) };
  let liveAgents: LiveCursorAgent[] = [];
  let cursorBudgets: CursorAccountBudget[] = [];
  let cursorUsageAt: string | null = null;
  const usageFresh = new Map<string, { signature: string; at: number }>();
  let cursorLastError: string | null = null;
  let cursorLastSyncedAt: string | null = null;
  let cursorPollTimer: ReturnType<typeof setInterval> | null = null;
  let syncEpoch = 0;
  const listeners = new Set<(snapshot: Snapshot) => void>();
  let depth = 0;
  let started = false;
  let tail = Promise.resolve();
  const sessions: AgentSession[] = (options.sessions ?? []).map((session) => ({ ...session }));
  const credentials = new Map<string, StoredCredential & { apiKey: string }>();
  const tokens: StoredToken[] = (options.tokens ?? []).map((token) => ({ ...token, scopes: [...token.scopes] }));
  const activeTask = new Map<string, string>();
  const waiters = new Map<string, (text: string) => void>();

  for (const stored of options.credentials ?? []) {
    try {
      credentials.set(stored.id, { ...stored, apiKey: openSecret(stored, secret) });
    } catch (error) {
      console.error("Skipping a credential that could not be opened.", error instanceof Error ? error.message : "unknown");
    }
  }

  function persist(work: () => Promise<void>) {
    tail = tail.then(work).catch((error) => {
      console.error("Room persist failed", error instanceof Error ? error.message : "unknown");
    });
  }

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
      sessions: sessions.map((session) => ({ ...session })),
      credentials: [...credentials.values()].map(credentialView),
      tokens: tokens.map(tokenView),
      liveAgents: liveAgents.map((agent) => ({
        ...agent,
        ownerId: cursorOwners[agent.id] ?? agent.ownerId,
      })),
      cursorUsage: {
        accounts: cursorBudgets.map((account) => ({ ...account })),
        lastSyncedAt: cursorUsageAt,
      },
      cursorSync: {
        configured: hasCursorSources(),
        connectedPersonIds: [...personCursorKeys.keys()],
        keys: [...keyHealth.entries()].map(([personId, status]) => ({ personId, ...status })),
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
    if (event.sessionId && !event.agentSessionId) event = { ...event, agentSessionId: event.sessionId };
    state = reduce(state, event);
    if ((event.type === "agent_update" || event.type === "question") && event.agentId && !event.agentId.startsWith("model:")) {
      activity[event.agentId] = event.body;
    }
    persist(() => store.appendEvent(event));
    if (
      event.type === "task_created" ||
      event.type === "task_assigned" ||
      event.type === "status_changed" ||
      event.type === "question"
    ) {
      persist(() => store.saveTasks(state.tasks));
    }
    emit();
  }

  if (!options.replay?.length) {
    for (const event of state.events) persist(() => store.appendEvent(event));
    persist(async () => {
      await store.saveProject(state.project);
      await store.savePeople(state.people);
      await store.saveTasks(state.tasks);
    });
  }

  function touchSession(session: AgentSession, patch: Partial<AgentSession>): void {
    Object.assign(session, patch, { lastActivityAt: now() });
    const copy = { ...session };
    persist(() => store.saveSession(copy));
  }

  function openSession(input: OpenSession): AgentSession {
    const existing = sessions.find(
      (session) =>
        session.taskId === input.taskId &&
        session.source === input.source &&
        session.provider === input.provider &&
        session.personId === input.personId &&
        (session.status === "running" || session.status === "waiting_input"),
    );
    if (existing) return existing;
    const session: AgentSession = {
      id: randomUUID(),
      projectId: state.project.id,
      taskId: input.taskId,
      personId: input.personId,
      agentId: input.agentId,
      source: input.source,
      provider: input.provider,
      model: input.model,
      status: "running",
      startedAt: now(),
      endedAt: null,
      lastActivityAt: now(),
    };
    sessions.push(session);
    persist(() => store.saveSession({ ...session }));
    push({
      id: randomUUID(),
      type: "session_started",
      at: now(),
      projectId: state.project.id,
      actorId: input.personId,
      personId: input.personId,
      agentId: input.agentId,
      taskId: input.taskId,
      sessionId: session.id,
      body: `${providerLabel(input.provider)} · ${input.model}`,
      payload: { source: input.source, provider: input.provider, model: input.model },
    });
    return session;
  }

  function logTurn(
    session: AgentSession,
    input: {
      role: TurnRole;
      content: string;
      model?: string | null;
      inputTokens?: number | null;
      outputTokens?: number | null;
      toolName?: string | null;
      toolCallId?: string | null;
      toolArgs?: unknown;
      toolResult?: unknown;
    },
  ): void {
    touchSession(session, {});
    persist(() =>
      store
        .appendTurn({
          sessionId: session.id,
          projectId: state.project.id,
          taskId: session.taskId,
          personId: session.personId,
          role: input.role,
          content: input.content,
          toolName: input.toolName ?? null,
          toolCallId: input.toolCallId ?? null,
          toolArgs: input.toolArgs ?? null,
          toolResult: input.toolResult ?? null,
          model: input.model ?? session.model,
          inputTokens: input.inputTokens ?? null,
          outputTokens: input.outputTokens ?? null,
          createdAt: now(),
        })
        .then(() => undefined),
    );
  }

  function publishUpdate(actorId: string, agentId: string | null, taskId: string, body: string): void {
    push({
      id: randomUUID(),
      type: "agent_update",
      at: now(),
      projectId: state.project.id,
      actorId,
      agentId,
      taskId,
      body,
    });
  }

  function createQuestion(input: {
    agentId: string;
    taskId: string;
    personId: string;
    body: string;
    choices: string[];
    sessionId: string | null;
  }): string {
    const id = randomUUID();
    push({
      id,
      type: "question",
      at: now(),
      projectId: state.project.id,
      actorId: input.agentId,
      agentId: input.agentId,
      taskId: input.taskId,
      personId: input.personId,
      body: input.body,
      choices: input.choices,
      sessionId: input.sessionId ?? undefined,
    });
    const session = input.sessionId ? sessions.find((item) => item.id === input.sessionId) : undefined;
    if (session) touchSession(session, { status: "waiting_input" });
    persist(() =>
      store.saveQuestion({
        id,
        projectId: state.project.id,
        taskId: input.taskId,
        sessionId: input.sessionId,
        personId: input.personId,
        body: input.body,
        choices: input.choices,
        status: "open",
        answer: null,
        answeredBy: null,
        answeredAt: null,
      }),
    );
    return id;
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
      const task = state.tasks.find((item) => item.id === taskId);
      const agent = state.agents.find((item) => item.id === agentId);
      const personId = task?.assigneeId ?? agent?.ownerId;
      if (task && personId) {
        const session = openSession({
          taskId,
          personId,
          agentId,
          source: "mock",
          provider: agent?.runtime ?? "mock",
          model: agent?.name ?? agentId,
        });
        logTurn(session, { role: "assistant", content: body });
      }
      publishUpdate(agentId, agentId, taskId, body);
    },
    ask(input) {
      createQuestion({ ...input, sessionId: null });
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
    const taskId = randomUUID();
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

  function repositoryConfig(): { repositoryUrl: string | null; startingRef: string | null } {
    const repositoryUrl =
      options.env?.CLOUD_AGENT_REPOSITORY?.trim() || process.env.CLOUD_AGENT_REPOSITORY?.trim() || null;
    const startingRef =
      options.env?.CLOUD_AGENT_STARTING_REF?.trim() || process.env.CLOUD_AGENT_STARTING_REF?.trim() || null;
    return { repositoryUrl, startingRef };
  }

  function cursorClientForPerson(personId: string): CursorClient | null {
    const key = personCursorKeys.get(personId);
    if (key) return createCursorClient(key);
    return sharedCursorClient;
  }

  function assign(
    actorId: string,
    taskId: string,
    assigneeId: string,
    agentId: string | null,
    extra: string[] = [],
  ): Result | Promise<Result> {
    const task = state.tasks.find((item) => item.id === taskId);
    if (!task) return { ok: false, message: "That task is not on the board." };
    if (task.status === "done") return { ok: false, message: "That task is already done." };
    const assigneeIds = unique([assigneeId, ...extra]);
    if (assigneeIds.some((id) => !state.people.some((person) => person.id === id))) {
      return { ok: false, message: "That person is not on this project." };
    }
    const launchNew = agentId === NEW_CURSOR_AGENT;
    const liveList = liveAgents.map((agent) => ({
      id: agent.id,
      ownerId: cursorOwners[agent.id] ?? agent.ownerId,
    }));
    if (agentId && !launchNew && !liveList.some((agent) => agent.id === agentId)) {
      return { ok: false, message: "That agent is not in the live Cursor pull. Connect a key and sync first." };
    }
    const actor = state.people.find((person) => person.id === actorId);
    if (actor?.role === "developer" && assigneeIds.some((id) => id !== actor.id)) {
      return { ok: false, message: "Developers can only assign themselves and their own Cursor agent." };
    }
    if (!canAssign(actor, assigneeId, agentId, liveList)) {
      return {
        ok: false,
        message: "Developers can only assign themselves and their own Cursor agent.",
      };
    }
    if (!agentId) {
      batch(() => {
        push({
          id: randomUUID(),
          type: "task_assigned",
          at: now(),
          projectId: state.project.id,
          actorId,
          taskId,
          personId: assigneeIds[0],
          assigneeIds,
          agentId: null,
          body: task.title,
        });
      });
      return { ok: true };
    }

    const client = cursorClientForPerson(assigneeIds[0]!) ?? cursorClientForPerson(actorId);
    if (!client) {
      return {
        ok: false,
        message: launchNew
          ? "Add a Cursor API key on Account before launching a new Grok Build agent."
          : "Add a Cursor API key on Account so the task can be sent to Grok Build.",
      };
    }

    return dispatchCursor(actorId, task, assigneeIds, agentId, launchNew, client);
  }

  async function dispatchCursor(
    actorId: string,
    task: Task,
    assigneeIds: string[],
    agentId: string,
    launchNew: boolean,
    client: CursorClient,
  ): Promise<Result> {
    const taskId = task.id;
    const prompt = cloudPromptFor(task, state.project.client, state.project.request);
    const fail = (message: string): Result => {
      publishUpdate(actorId, launchNew ? null : agentId, taskId, message);
      return { ok: false, message };
    };
    let linkedId = agentId;
    let linkedName = liveAgents.find((agent) => agent.id === agentId)?.name ?? agentId;
    try {
      if (launchNew) {
        const { repositoryUrl, startingRef } = repositoryConfig();
        const created = await client.createAgent({
          prompt,
          name: task.title.slice(0, 100),
          repositoryUrl,
          startingRef,
        });
        linkedId = created.agent.id;
        linkedName = created.agent.name || task.title;
        if (!linkedId.startsWith("bc-")) {
          return fail("Grok Build failed: create returned no agent id. Check the Cursor API key permissions.");
        }
        cursorOwners[linkedId] = assigneeIds[0]!;
        liveAgents = mergeLiveAgents([
          liveAgents,
          [
            {
              id: linkedId,
              name: linkedName,
              status: created.agent.status || "ACTIVE",
              url: created.agent.url || `https://cursor.com/agents/${linkedId}`,
              createdAt: created.agent.createdAt || now(),
              updatedAt: created.agent.updatedAt || now(),
              latestRunId: created.run?.id ?? created.agent.latestRunId ?? null,
              runStatus: created.run?.status ?? "CREATING",
              runUpdatedAt: created.run?.updatedAt ?? now(),
              ownerId: assigneeIds[0]!,
            },
          ],
        ]);
        startCursorPoll();
      } else {
        await client.sendRun(agentId, prompt, false);
        cursorOwners[agentId] = cursorOwners[agentId] ?? assigneeIds[0]!;
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown error";
      const message = detail.startsWith("Cursor ") ? detail : `Grok Build failed: ${detail}`;
      return fail(message);
    }

    batch(() => {
      push({
        id: randomUUID(),
        type: "task_assigned",
        at: now(),
        projectId: state.project.id,
        actorId,
        taskId,
        personId: assigneeIds[0],
        assigneeIds,
        agentId: linkedId,
        body: task.title,
      });
      if (task.status === "up_next" || launchNew) {
        ctx.setStatus(taskId, "in_progress", actorId, launchNew ? "Started a Grok Build agent." : "Sent the task to Grok Build.");
      }
      publishUpdate(
        actorId,
        linkedId,
        taskId,
        launchNew ? `Grok Build agent ${linkedName} started.` : "Sent the task prompt to Grok Build.",
      );
    });
    return { ok: true };
  }

  function credentialFor(session: AgentSession): (StoredCredential & { apiKey: string }) | undefined {
    return [...credentials.values()].find(
      (item) =>
        item.provider === session.provider && (item.ownerPersonId === null || item.ownerPersonId === session.personId),
    );
  }

  async function runInApp(session: AgentSession, task: Task, answer: string | null): Promise<void> {
    const credential = credentialFor(session);
    if (!credential) {
      publishUpdate(session.personId, session.agentId, task.id, "No model key is saved for this session.");
      touchSession(session, { status: "error", endedAt: now() });
      return;
    }
    const prompt = promptFor(task, answer, state.project.client, state.project.request);
    logTurn(session, { role: "user", content: prompt, model: session.model });
    const applyText = (text: string) => {
      logTurn(session, { role: "assistant", content: text, model: session.model });
      const report = parseGrokReport(text);
      if (!report) {
        publishUpdate(`model:${session.provider}`, session.agentId, task.id, "The model came back with nothing to show.");
        return;
      }
      publishUpdate(`model:${session.provider}`, session.agentId, task.id, report.update);
      if (session.agentId) ctx.setActivity(session.agentId, report.activity);
      if (report.question) {
        const personId = task.assigneeId ?? session.personId;
        createQuestion({
          agentId: `model:${session.provider}`,
          taskId: task.id,
          personId,
          body: report.question.body,
          choices: report.question.choices,
          sessionId: session.id,
        });
        return;
      }
      ctx.setStatus(task.id, report.status, `model:${session.provider}`, report.update);
      if (report.status === "done") touchSession(session, { status: "done", endedAt: now() });
      else touchSession(session, { status: "running" });
    };
    try {
      const ran = await runWithSdkTools({
        provider: session.provider,
        apiKey: credential.apiKey,
        model: session.model,
        baseUrl: credential.baseUrl,
        prompt,
        postUpdate: (body) => publishUpdate(session.personId, session.agentId, task.id, body),
        askTeam: async (body, choices) => {
          const questionId = createQuestion({
            agentId: `model:${session.provider}`,
            taskId: task.id,
            personId: task.assigneeId ?? session.personId,
            body,
            choices,
            sessionId: session.id,
          });
          return (await waitForAnswer(questionId, 14 * 60 * 1000)) ?? "";
        },
      });
      for (const call of ran.toolCalls) {
        logTurn(session, {
          role: "tool",
          content: typeof call.result === "string" ? call.result : JSON.stringify(call.result),
          model: session.model,
          toolName: call.name,
          toolCallId: call.id,
          toolArgs: call.args,
          toolResult: call.result,
        });
      }
      if (ran.asked) {
        if (ran.text) logTurn(session, { role: "assistant", content: ran.text, model: session.model });
        return;
      }
      if (ran.text) applyText(ran.text);
      else publishUpdate(`model:${session.provider}`, session.agentId, task.id, "The model came back with nothing to show.");
    } catch (error) {
      console.error("In-app model failed", error instanceof Error ? error.message : "unknown");
      try {
        const text =
          session.provider === "xai"
            ? await completeWithGrok(credential.apiKey, session.model, prompt)
            : await completeWithProvider({
                provider: session.provider,
                apiKey: credential.apiKey,
                model: session.model,
                baseUrl: credential.baseUrl,
                prompt,
              });
        applyText(text);
      } catch (fallbackError) {
        console.error("In-app fallback failed", fallbackError instanceof Error ? fallbackError.message : "unknown");
        publishUpdate(session.personId, session.agentId, task.id, "The model could not be reached. The task stays in progress.");
        touchSession(session, { status: "error" });
      }
    }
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
      persist(() =>
        store.saveQuestion({
          id: question.id,
          projectId: state.project.id,
          taskId: question.taskId,
          sessionId: question.sessionId,
          personId: question.personId,
          body: question.body,
          choices: question.choices,
          status: "answered",
          answer: clean,
          answeredBy: actorId,
          answeredAt: now(),
        }),
      );
      const waiting = waiters.get(questionId);
      if (waiting) {
        waiters.delete(questionId);
        waiting(clean);
      }
      const session = question.sessionId ? sessions.find((item) => item.id === question.sessionId) : undefined;
      if (session?.source === "in_app") {
        const task = state.tasks.find((item) => item.id === question.taskId);
        touchSession(session, { status: "running" });
        ctx.setStatus(question.taskId, "in_progress", session.personId, "Continuing from the answer.");
        // ask_team is still inside the model call. A JSON-only question has no waiter, so start again.
        if (!waiting && task) void runInApp(session, task, clean);
        return;
      }
      bridges[question.agentId]?.onAnswer(ctx, question, clean);
    });
    return { ok: true };
  }

  function saveCredential(
    actorId: string,
    input: { provider: string; apiKey: string; defaultModel: string; label?: string; baseUrl?: string; shared?: boolean },
  ): Result {
    const provider = providerById(input.provider);
    if (!provider) return { ok: false, message: "That provider is not supported." };
    if (!input.apiKey.trim()) return { ok: false, message: "Paste an API key." };
    const actor = state.people.find((person) => person.id === actorId);
    if (!actor) return { ok: false, message: "That person is not on this project." };
    if (input.shared && actor.role !== "pm" && actor.role !== "admin") {
      return { ok: false, message: "Only a project manager can share a key." };
    }
    const sealed = sealSecret(input.apiKey.trim(), secret);
    const credential: StoredCredential & { apiKey: string } = {
      id: randomUUID(),
      ownerPersonId: input.shared ? null : actorId,
      provider: provider.id,
      label: input.label?.trim() || provider.label,
      defaultModel: input.defaultModel.trim() || provider.defaultModel,
      baseUrl: input.baseUrl?.trim() || null,
      projectId: input.shared ? state.project.id : null,
      createdAt: now(),
      rotatedAt: null,
      apiKey: input.apiKey.trim(),
      ...sealed,
    };
    credentials.set(credential.id, credential);
    const stored: StoredCredential = {
      id: credential.id,
      ownerPersonId: credential.ownerPersonId,
      provider: credential.provider,
      label: credential.label,
      defaultModel: credential.defaultModel,
      baseUrl: credential.baseUrl,
      projectId: credential.projectId,
      createdAt: credential.createdAt,
      rotatedAt: credential.rotatedAt,
      encryptedApiKey: credential.encryptedApiKey,
      keyNonce: credential.keyNonce,
      keyTag: credential.keyTag,
    };
    persist(() => store.saveCredential(stored));
    push({
      id: randomUUID(),
      type: "credential_set",
      at: now(),
      projectId: state.project.id,
      actorId,
      personId: actorId,
      body: `${credential.label} (${provider.label})`,
      payload: { provider: provider.id, label: credential.label },
    });
    return { ok: true };
  }

  function revokeCredential(actorId: string, credentialId: string): Result {
    const credential = credentials.get(credentialId);
    if (!credential) return { ok: false, message: "That key is not saved." };
    const actor = state.people.find((person) => person.id === actorId);
    const owns = credential.ownerPersonId === actorId;
    if (!owns && actor?.role !== "pm" && actor?.role !== "admin") return { ok: false, message: "You cannot remove that key." };
    credentials.delete(credentialId);
    persist(() => store.deleteCredential(credentialId));
    emit();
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
      return { ok: false, message: "Add a Cursor API key on Account first." };
    }
    if (ownerId === null) {
      if (actor.role === "developer" && cursorOwners[cursorAgentId] !== actor.id) {
        return { ok: false, message: "Developers can only unclaim their own agents." };
      }
      if (actor.role !== "admin" && actor.role !== "pm" && cursorOwners[cursorAgentId] !== actor.id) {
        return { ok: false, message: "Only the project manager can unclaim that agent." };
      }
      delete cursorOwners[cursorAgentId];
      persistClaims();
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
    persistClaims();
    emit();
    return { ok: true };
  }

  function persistClaims(): void {
    persist(() => store.saveCursorClaims({ ...cursorOwners }));
  }

  function startAgent(actorId: string, taskId: string, credentialId: string, model?: string): Result {
    const task = state.tasks.find((item) => item.id === taskId);
    if (!task) return { ok: false, message: "That task is not on the board." };
    if (task.status === "done") return { ok: false, message: "That task is already done." };
    const credential = credentials.get(credentialId);
    if (!credential) return { ok: false, message: "Save a model key first." };
    if (credential.ownerPersonId && credential.ownerPersonId !== actorId) {
      return { ok: false, message: "That key belongs to someone else." };
    }
    const session = openSession({
      taskId,
      personId: actorId,
      agentId: task.agentId,
      source: "in_app",
      provider: credential.provider,
      model: model?.trim() || credential.defaultModel,
    });
    if (task.status === "up_next" || task.status === "needs_input") {
      ctx.setStatus(taskId, "in_progress", actorId, "Picked up the task.");
    }
    const current = state.tasks.find((item) => item.id === taskId) ?? task;
    void runInApp(session, current, null);
    return { ok: true };
  }

  function revokeToken(actorId: string, tokenId: string): Result {
    const token = tokens.find((item) => item.id === tokenId);
    if (!token || token.revokedAt) return { ok: false, message: "That token is not active." };
    const actor = state.people.find((person) => person.id === actorId);
    if (token.personId !== actorId && actor?.role !== "pm" && actor?.role !== "admin") {
      return { ok: false, message: "You cannot revoke that token." };
    }
    token.revokedAt = now();
    persist(() => store.saveToken({ ...token, scopes: [...token.scopes] }));
    emit();
    return { ok: true };
  }

  function declareSession(
    actorId: string,
    taskId: string,
    provider: string,
    model: string,
  ): Result & { sessionId?: string } {
    const task = state.tasks.find((item) => item.id === taskId);
    if (!task) return { ok: false, message: "That task is not on the board." };
    if (!canReadTask(actorId, taskId)) return { ok: false, message: "You cannot open a session on that task." };
    const session = openSession({
      taskId,
      personId: actorId,
      agentId: task.agentId,
      source: "hook",
      provider: provider || "external",
      model: model || "external",
    });
    return { ok: true, sessionId: session.id };
  }

  function bindSession(actorId: string, taskId: string): Result {
    if (!state.tasks.some((task) => task.id === taskId)) return { ok: false, message: "That task is not on the board." };
    activeTask.set(actorId, taskId);
    return { ok: true };
  }

  function mintToken(personId: string, name: string, scopes: TokenScope[], taskId?: string | null): { id: string; name: string; token: string } {
    const raw = mintRawToken();
    const stored: StoredToken = {
      id: randomUUID(),
      personId,
      name: name.trim(),
      tokenHash: hashToken(raw),
      scopes,
      activeTaskId: taskId ?? activeTask.get(personId) ?? null,
      createdAt: now(),
      expiresAt: null,
      lastUsedAt: null,
      revokedAt: null,
    };
    tokens.push(stored);
    persist(() => store.saveToken({ ...stored, scopes: [...stored.scopes] }));
    emit();
    return { id: stored.id, name: stored.name, token: raw };
  }

  function findToken(raw: string): StoredToken | null {
    const token = tokens.find((item) => item.tokenHash === hashToken(raw) && !item.revokedAt);
    if (!token) return null;
    if (token.expiresAt && Date.parse(token.expiresAt) <= Date.now()) return null;
    token.lastUsedAt = now();
    persist(() => store.saveToken({ ...token, scopes: [...token.scopes] }));
    return token;
  }

  function canReadTask(personId: string, taskId: string): boolean {
    const who = state.people.find((person) => person.id === personId);
    const task = state.tasks.find((item) => item.id === taskId);
    if (!who || !task) return false;
    if (who.role === "pm" || who.role === "admin") return true;
    return task.assigneeId === personId || task.assigneeIds.includes(personId);
  }

  function canReadPerson(actorId: string, subjectId: string): boolean {
    if (actorId === subjectId) return true;
    const role = state.people.find((person) => person.id === actorId)?.role;
    return role === "pm" || role === "admin";
  }

  async function reloadCursorKeys(): Promise<void> {
    await tail;
    let sealed: Array<{ personId: string } & SealedSecret> = [];
    try {
      sealed = await store.loadCursorKeys();
    } catch (error) {
      console.error("Cursor keys could not be read.", error instanceof Error ? error.message : "unknown");
      return;
    }
    const next = new Map<string, string>();
    const unreadable = new Set<string>();
    for (const item of sealed) {
      try {
        next.set(item.personId, openSecret(item, secret));
      } catch {
        unreadable.add(item.personId);
      }
    }
    personCursorKeys.clear();
    for (const [personId, apiKey] of next) personCursorKeys.set(personId, apiKey);
    for (const personId of [...keyHealth.keys()]) {
      if (!next.has(personId) && !unreadable.has(personId)) keyHealth.delete(personId);
    }
    for (const personId of unreadable) {
      keyHealth.set(personId, { state: "unreadable", detail: "A Cursor key is saved, but it could not be opened." });
    }
  }

  async function probeCursorKey(apiKey: string): Promise<string | null> {
    try {
      await createCursorClient(apiKey).listAgents(1);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "That Cursor key was rejected.";
    }
  }

  async function checkCursorKey(apiKey: string): Promise<Result> {
    const detail = await probeCursorKey(apiKey);
    if (detail) return { ok: false, message: detail };
    return { ok: true };
  }

  function statusFor(personId: string): CursorKeyStatus {
    const saved = keyHealth.get(personId);
    if (saved) return { personId, state: saved.state, detail: saved.detail };
    if (personCursorKeys.has(personId)) return { personId, state: "healthy", detail: null };
    return { personId, state: "missing", detail: null };
  }

  async function cursorKeyStatus(personId: string): Promise<CursorKeyStatus> {
    await reloadCursorKeys();
    const key = personCursorKeys.get(personId);
    if (!key) {
      const saved = keyHealth.get(personId);
      if (saved?.state === "unreadable") return { personId, state: "unreadable", detail: saved.detail };
      return { personId, state: "missing", detail: null };
    }
    const detail = await probeCursorKey(key);
    const status: CursorKeyStatus = detail
      ? { personId, state: "invalid", detail }
      : { personId, state: "healthy", detail: null };
    keyHealth.set(personId, status);
    if (!detail) startCursorPoll();
    emit();
    return status;
  }

  async function loadAccountCursorKey(personId: string): Promise<CursorKeyStatus> {
    await reloadCursorKeys();
    if (personCursorKeys.has(personId)) startCursorPoll();
    try {
      await syncCursor();
    } catch (error) {
      console.error("Cursor agents could not be loaded.", error instanceof Error ? error.message : "unknown");
      if (!keyHealth.has(personId)) return cursorKeyStatus(personId);
    }
    return statusFor(personId);
  }

  function connectCursor(actorId: string, apiKey: string): Result {
    if (!state.people.some((person) => person.id === actorId)) {
      return { ok: false, message: "Unknown seat." };
    }
    personCursorKeys.set(actorId, apiKey);
    persist(() => store.saveCursorKey(actorId, sealSecret(apiKey, secret)));
    emit();
    startCursorPoll();
    void syncCursor();
    return { ok: true };
  }

  function disconnectCursor(actorId: string): Result {
    const hadKey = personCursorKeys.delete(actorId);
    const hadStatus = keyHealth.delete(actorId);
    if (!hadKey && !hadStatus) {
      return { ok: false, message: "No Cursor key connected for this seat." };
    }
    persist(() => store.saveCursorKey(actorId, null));
    emit();
    void syncCursor();
    return { ok: true };
  }

  function cursorClientFor(agentId: string): CursorClient | null {
    const ownerId = cursorOwners[agentId] ?? liveAgents.find((agent) => agent.id === agentId)?.ownerId ?? null;
    const key = (ownerId && personCursorKeys.get(ownerId)) || sharedApiKey || null;
    if (key) return createCursorClient(key);
    return sharedCursorClient;
  }

  async function instruct(actorId: string, agentId: string, taskId: string, text: string): Promise<Result> {
    const actor = state.people.find((person) => person.id === actorId);
    if (!actor) return { ok: false, message: "Unknown seat." };
    const task = state.tasks.find((item) => item.id === taskId);
    if (!task) return { ok: false, message: "That task is not on the board." };
    const agent = liveAgents.find((item) => item.id === agentId);
    if (!agent) return { ok: false, message: "That agent is not in the live Cursor list." };
    const ownerId = cursorOwners[agentId] ?? agent.ownerId;
    if (actor.role !== "pm" && actor.role !== "admin" && ownerId !== actorId) {
      return { ok: false, message: "Only the project manager or the agent’s owner can send a command." };
    }
    const client = cursorClientFor(agentId);
    if (!client) return { ok: false, message: "Add a Cursor API key on Account before sending a command." };
    const clean = text.trim();
    if (!clean) return { ok: false, message: "Write a command first." };
    try {
      await client.sendRun(agentId, clean, runIsBusy(agent.runStatus));
    } catch (error) {
      const detail = error instanceof Error ? error.message : "The command could not be sent.";
      const message = detail.startsWith("Cursor ") ? detail : `Grok Build failed: ${detail}`;
      publishUpdate(actorId, agentId, taskId, message);
      return { ok: false, message };
    }
    push({
      id: randomUUID(),
      type: "agent_update",
      at: now(),
      projectId: state.project.id,
      actorId,
      agentId,
      taskId,
      body: clean,
    });
    if (task.status === "up_next" || task.status === "needs_input") {
      ctx.setStatus(taskId, "in_progress", actorId, "Sent a command.");
    }
    const session = sessions.find(
      (item) => item.taskId === taskId && item.agentId === agentId && (item.status === "running" || item.status === "waiting_input"),
    );
    if (session) logTurn(session, { role: "user", content: clean, model: session.model });
    void syncCursor();
    return { ok: true };
  }

  function handle(socketId: string, message: Extract<ClientMessage, { type: "instruct" }>): Promise<Result>;
  function handle(socketId: string, message: Exclude<ClientMessage, { type: "instruct" }>): Result;
  function handle(socketId: string, message: ClientMessage): Result | Promise<Result>;
  function handle(socketId: string, message: ClientMessage): Result | Promise<Result> {
    if (message.type === "join") return join(socketId, message.personId);
    const actor = seat(socketId);
    if (typeof actor !== "string") return actor;
    switch (message.type) {
      case "create_task":
        return createTask(actor, message.title);
      case "assign":
        return assign(actor, message.taskId, message.assigneeId, message.agentId, message.assigneeIds);
      case "answer":
        return answer(actor, message.questionId, message.text);
      case "set_credential":
        return saveCredential(actor, message);
      case "revoke_credential":
        return revokeCredential(actor, message.credentialId);
      case "start_agent":
        return startAgent(actor, message.taskId, message.credentialId, message.model);
      case "bind_session":
        return bindSession(actor, message.taskId);
      case "claim_agent":
        return claimAgent(actor, message.cursorAgentId, message.ownerId);
      case "connect_cursor":
        return connectCursor(actor, message.apiKey);
      case "disconnect_cursor":
        return disconnectCursor(actor);
      case "instruct":
        return instruct(actor, message.agentId, message.taskId, message.text);
      default: {
        const unreachable: never = message;
        return unreachable;
      }
    }
  }

  function waitForAnswer(questionId: string, ms: number): Promise<string | null> {
    const existing = state.questions.find((question) => question.id === questionId);
    if (!existing) return Promise.resolve(null);
    if (existing.answer) return Promise.resolve(existing.answer);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        waiters.delete(questionId);
        resolve(null);
      }, ms);
      waiters.set(questionId, (text) => {
        clearTimeout(timer);
        resolve(text);
      });
    });
  }

  function requireTask(taskId: string): Task | Result {
    const task = state.tasks.find((item) => item.id === taskId);
    if (!task) return { ok: false, message: "That task is not on the board." };
    return task;
  }

  async function accountUsage(
    client: CursorClient,
    agents: Array<{ id: string; archived: boolean }>,
  ): Promise<{
    usage: CursorTokenUsage;
    chargedCents: number | null;
    agentCount: number;
    archivedAgentCount: number;
    error: string | null;
  }> {
    const results: Array<{ usage: CursorTokenUsage; chargedCents: number | null; archived: boolean } | { error: string }> = new Array(
      agents.length,
    );
    let cursor = 0;
    async function pullOne(): Promise<void> {
      for (;;) {
        const index = cursor;
        cursor += 1;
        const agent = agents[index];
        if (!agent) return;
        try {
          const pulled = await client.getUsage(agent.id);
          results[index] = { usage: pulled, chargedCents: pulled.chargedCents, archived: agent.archived };
        } catch (failure) {
          results[index] = { error: failure instanceof Error ? failure.message.slice(0, 240) : "Usage could not be read." };
        }
      }
    }
    const workers = Math.max(1, Math.min(4, agents.length));
    await Promise.all(Array.from({ length: agents.length === 0 ? 0 : workers }, () => pullOne()));
    let usage = emptyTokenUsage();
    let chargedCents = 0;
    let sawCost = false;
    let agentCount = 0;
    let archivedAgentCount = 0;
    let error: string | null = null;
    for (const result of results) {
      if (!result) continue;
      if ("error" in result) {
        if (!error) error = result.error;
        continue;
      }
      usage = addTokenUsage(usage, result.usage);
      if (result.chargedCents != null) {
        sawCost = true;
        chargedCents += result.chargedCents;
      }
      agentCount += 1;
      if (result.archived) archivedAgentCount += 1;
    }
    return { usage, chargedCents: sawCost ? chargedCents : null, agentCount, archivedAgentCount, error };
  }

  async function agentsForBudget(
    client: CursorClient,
    liveAgentIds: string[],
  ): Promise<{ agents: Array<{ id: string; archived: boolean }>; error: string | null; truncated: boolean }> {
    try {
      const listed = await client.listAllAgents();
      const current = listed.filter((agent) => agent.id && agent.status !== "ARCHIVED").map((agent) => ({ id: agent.id, archived: false }));
      const archived = listed.filter((agent) => agent.id && agent.status === "ARCHIVED").map((agent) => ({ id: agent.id, archived: true }));
      const combined = [...current, ...archived];
      const cap = 200;
      return { agents: combined.slice(0, cap), error: null, truncated: combined.length > cap };
    } catch (failure) {
      const message = failure instanceof Error ? failure.message.slice(0, 240) : "Archived agents could not be listed.";
      return { agents: liveAgentIds.map((id) => ({ id, archived: false })), error: message, truncated: false };
    }
  }

  function budgetRow(
    personId: string | null,
    pulled: {
      usage: CursorTokenUsage;
      chargedCents: number | null;
      agentCount: number;
      archivedAgentCount: number;
      error: string | null;
    },
    money: CursorAccountMoney,
    listNote: string | null,
  ): CursorAccountBudget {
    const note = [money.note, listNote].filter(Boolean).join(" ") || null;
    return {
      personId,
      ...pulled.usage,
      chargedCents: pulled.chargedCents,
      spendCents: money.spendCents,
      overallSpendCents: money.overallSpendCents,
      limitDollars: money.limitDollars,
      moneyNote: note,
      agentCount: pulled.agentCount,
      archivedAgentCount: pulled.archivedAgentCount,
      error: pulled.error,
    };
  }

  async function refreshBudgets(
    epoch: number,
    sources: Array<{ personId: string | null; client: CursorClient; liveAgentIds: string[] }>,
  ): Promise<void> {
    const interval = options.usagePollMs ?? 60_000;
    const seen = new Set<string>();
    const next: CursorAccountBudget[] = [];
    const kept = new Set<string>();
    for (const source of sources) {
      const key = source.personId ?? "shared";
      kept.add(key);
      const listed = await agentsForBudget(source.client, source.liveAgentIds);
      if (epoch !== syncEpoch) return;
      const agents = listed.agents.filter((agent) => {
        if (seen.has(agent.id)) return false;
        seen.add(agent.id);
        return true;
      });
      const signature = agents
        .map((agent) => `${agent.archived ? "a" : "c"}:${agent.id}`)
        .sort()
        .join("\n");
      const fresh = usageFresh.get(key);
      const previous = cursorBudgets.find((account) => account.personId === source.personId);
      if (fresh && fresh.signature === signature && Date.now() - fresh.at < interval && previous) {
        next.push(previous);
        continue;
      }
      const [pulled, money] = await Promise.all([accountUsage(source.client, agents), source.client.getAccountMoney()]);
      if (epoch !== syncEpoch) return;
      const listNote = [listed.error, listed.truncated ? "Usage covers the 200 newest current and archived agents." : null]
        .filter(Boolean)
        .join(" ");
      next.push(budgetRow(source.personId, pulled, money, listNote || null));
      usageFresh.set(key, { signature, at: Date.now() });
    }
    if (epoch !== syncEpoch) return;
    for (const key of [...usageFresh.keys()]) {
      if (!kept.has(key)) usageFresh.delete(key);
    }
    cursorBudgets = next;
    cursorUsageAt = now();
  }

  async function syncCursor(): Promise<void> {
    const epoch = ++syncEpoch;
    await reloadCursorKeys();
    if (epoch !== syncEpoch) return;
    if (!hasCursorSources()) {
      liveAgents = [];
      cursorBudgets = [];
      cursorUsageAt = null;
      usageFresh.clear();
      cursorLastError = null;
      emit();
      return;
    }
    const batches: LiveCursorAgent[][] = [];
    const sources: Array<{ personId: string | null; client: CursorClient; liveAgentIds: string[] }> = [];
    const errors: string[] = [];
    for (const [personId, key] of personCursorKeys) {
      try {
        const client = createCursorClient(key);
        const batch = await pullLiveAgents(client, cursorOwners, personId);
        batches.push(batch);
        sources.push({ personId, client, liveAgentIds: batch.map((agent) => agent.id) });
        keyHealth.set(personId, { state: "healthy", detail: null });
      } catch (error) {
        const who = state.people.find((person) => person.id === personId)?.name ?? personId;
        const detail = error instanceof Error ? error.message : "sync failed";
        errors.push(`${who}: ${detail}`);
        keyHealth.set(personId, { state: "invalid", detail });
      }
    }
    if (sharedCursorClient) {
      try {
        const batch = await pullLiveAgents(sharedCursorClient, cursorOwners, null);
        batches.push(batch);
        sources.push({ personId: null, client: sharedCursorClient, liveAgentIds: batch.map((agent) => agent.id) });
      } catch (error) {
        errors.push(`shared: ${error instanceof Error ? error.message : "sync failed"}`);
      }
    }
    if (epoch !== syncEpoch) return;
    const previous = liveAgents;
    liveAgents = mergeLiveAgents(batches);
    const retained = previous.filter((agent) => {
      if (liveAgents.some((item) => item.id === agent.id)) return false;
      if (cursorOwners[agent.id]) return true;
      return state.tasks.some((task) => task.agentId === agent.id && task.status !== "done");
    });
    if (retained.length > 0) liveAgents = mergeLiveAgents([liveAgents, retained]);
    if (epoch !== syncEpoch) return;
    cursorLastError = errors.length > 0 ? errors.join(" · ") : null;
    cursorLastSyncedAt = now();
    emit();
    await refreshBudgets(epoch, sources);
    if (epoch !== syncEpoch) return;
    emit();
  }

  function startCursorPoll(): void {
    if (cursorPollTimer) return;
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

  function ensurePerson(person: Person): void {
    const next = {
      ...person,
      memberships: person.memberships.map((membership) => ({ ...membership })),
    };
    const existing = state.people.some((item) => item.id === person.id);
    state = {
      ...state,
      people: existing
        ? state.people.map((item) => (item.id === person.id ? { ...item, ...next } : item))
        : [...state.people, next],
    };
    persist(() => store.savePeople(state.people));
    emit();
  }

  function removePerson(personId: string): Result {
    if (!state.people.some((item) => item.id === personId)) return { ok: false, message: "That person is not on this project." };
    if (state.tasks.some((task) => task.assigneeId === personId || task.assigneeIds.includes(personId))) {
      return { ok: false, message: "Reassign their tasks before removing them." };
    }
    state = { ...state, people: state.people.filter((item) => item.id !== personId) };
    persist(() => store.savePeople(state.people));
    emit();
    return { ok: true };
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
    ensurePerson,
    removePerson,
    start,
    watchCursor: startCursorPoll,
    syncCursor,
    boardRecord,
    replaceBoard,
    touch,
    hasSeat() {
      return seats.size > 0;
    },
    flushed: () => tail,
    connectCursor,
    disconnectCursor,
    checkCursorKey,
    cursorKeyStatus,
    loadAccountCursorKey,
    saveCredential,
    revokeCredential,
    revokeToken,
    declareSession,
    startAgent,
    mintToken,
    findToken,
    openCredential(credentialId: string): string | null {
      return credentials.get(credentialId)?.apiKey ?? null;
    },
    canReadTask,
    canReadPerson,
    bindToken(tokenId: string, taskId: string): Result {
      const token = tokens.find((item) => item.id === tokenId && !item.revokedAt);
      const task = requireTask(taskId);
      if (!token) return { ok: false, message: "That token is not active." };
      if ("ok" in task) return task;
      token.activeTaskId = taskId;
      activeTask.set(token.personId, taskId);
      persist(() => store.saveToken({ ...token, scopes: [...token.scopes] }));
      emit();
      return { ok: true };
    },
    postUpdate(personId: string, taskId: string, body: string): Result {
      const task = requireTask(taskId);
      if ("ok" in task) return task;
      const clean = body.trim();
      if (!clean) return { ok: false, message: "Write an update first." };
      const session = openSession({
        taskId,
        personId,
        agentId: task.agentId,
        source: "mcp",
        provider: "external",
        model: "external",
      });
      logTurn(session, { role: "assistant", content: clean, model: "external" });
      publishUpdate(personId, task.agentId, taskId, clean);
      return { ok: true };
    },
    setExternalStatus(personId: string, taskId: string, status: TaskStatus): Result {
      const task = requireTask(taskId);
      if ("ok" in task) return task;
      ctx.setStatus(taskId, status, personId, `Marked ${status.replace(/_/g, " ")}.`);
      return { ok: true };
    },
    askTeam(personId: string, taskId: string, body: string, choices: string[]): Result & { questionId?: string } {
      const task = requireTask(taskId);
      if ("ok" in task) return task;
      const clean = body.trim();
      const options = choices.map((choice) => choice.trim()).filter(Boolean).slice(0, 3);
      if (!clean) return { ok: false, message: "Write a question first." };
      if (options.length < 2) return { ok: false, message: "Give at least two choices." };
      const session = openSession({
        taskId,
        personId,
        agentId: task.agentId,
        source: "mcp",
        provider: "external",
        model: "external",
      });
      logTurn(session, { role: "assistant", content: clean, model: "external" });
      const questionId = createQuestion({
        agentId: "model:external",
        taskId,
        personId: task.assigneeId ?? personId,
        body: clean,
        choices: options,
        sessionId: session.id,
      });
      return { ok: true, questionId };
    },
    waitForAnswer,
    activeTaskFor(personId: string): string | null {
      return activeTask.get(personId) ?? null;
    },
    async listTurns(filter: { taskId?: string; personId?: string; sessionId?: string; limit?: number; before?: string }) {
      await tail;
      return store.listTurns(filter);
    },
    async recordProxy(input: {
      personId: string;
      taskId: string;
      provider: string;
      model: string;
      messages: ChatMessage[];
      assistantText: string;
      inputTokens: number | null;
      outputTokens: number | null;
      toolTurns?: CapturedTool[];
    }) {
      const task = state.tasks.find((item) => item.id === input.taskId);
      const session = openSession({
        taskId: input.taskId,
        personId: input.personId,
        agentId: task?.agentId ?? null,
        source: "proxy",
        provider: input.provider,
        model: input.model,
      });
      for (const message of input.messages) {
        const role: TurnRole | null =
          message.role === "system" || message.role === "user" || message.role === "assistant" ? message.role : null;
        if (!role || message.role === "tool") continue;
        const content = typeof message.content === "string" ? message.content : JSON.stringify(message.content ?? "");
        if (!content) continue;
        logTurn(session, { role, content, model: input.model });
      }
      for (const call of [...turnsFromMessages(input.messages), ...(input.toolTurns ?? [])]) {
        logTurn(session, {
          role: "tool",
          content: call.content || (typeof call.toolResult === "string" ? call.toolResult : JSON.stringify(call.toolArgs ?? "")),
          model: input.model,
          toolName: call.toolName,
          toolCallId: call.toolCallId,
          toolArgs: call.toolArgs,
          toolResult: call.toolResult,
        });
      }
      if (input.assistantText) {
        logTurn(session, {
          role: "assistant",
          content: input.assistantText,
          model: input.model,
          inputTokens: input.inputTokens,
          outputTokens: input.outputTokens,
        });
        publishUpdate(input.personId, task?.agentId ?? null, input.taskId, input.assistantText.slice(0, 280));
      }
      await tail;
    },
    async recordIngest(input: {
      personId: string;
      taskId: string;
      provider: string;
      model: string;
      sessionId?: string;
      turns: {
        role: TurnRole;
        content: string;
        toolName?: string | null;
        toolCallId?: string | null;
        toolArgs?: unknown;
        toolResult?: unknown;
      }[];
    }): Promise<Result & { sessionId?: string }> {
      const task = requireTask(input.taskId);
      if ("ok" in task) return task;
      let session = input.sessionId ? sessions.find((item) => item.id === input.sessionId) : undefined;
      if (!session) {
        session = openSession({
          taskId: input.taskId,
          personId: input.personId,
          agentId: task.agentId,
          source: "hook",
          provider: input.provider,
          model: input.model,
        });
      }
      let lastAssistant = "";
      for (const turn of input.turns) {
        logTurn(session, {
          role: turn.role,
          content: turn.content,
          model: input.model,
          toolName: turn.toolName,
          toolCallId: turn.toolCallId,
          toolArgs: turn.toolArgs,
          toolResult: turn.toolResult,
        });
        if (turn.role === "assistant") lastAssistant = turn.content;
      }
      if (lastAssistant) publishUpdate(input.personId, task.agentId, input.taskId, lastAssistant.slice(0, 280));
      await tail;
      return { ok: true, sessionId: session.id };
    },
    endSession(personId: string, sessionId: string): Result {
      const session = sessions.find((item) => item.id === sessionId);
      if (!session) return { ok: false, message: "That session is not in the room." };
      const actor = state.people.find((person) => person.id === personId);
      if (session.personId !== personId && actor?.role !== "pm" && actor?.role !== "admin") {
        return { ok: false, message: "That session is not yours." };
      }
      touchSession(session, { status: "done", endedAt: now() });
      push({
        id: randomUUID(),
        type: "session_ended",
        at: now(),
        projectId: state.project.id,
        actorId: personId,
        personId,
        taskId: session.taskId,
        sessionId: session.id,
        agentId: session.agentId,
        body: "Session closed.",
      });
      return { ok: true };
    },
    get state(): RoomState {
      return state;
    },
  };
}

export type Room = ReturnType<typeof createRoom>;
