import { randomUUID } from "node:crypto";
import { canAnswerQuestion, canAssign, canCreateTasks, canManage, NEW_CURSOR_AGENT } from "../lib/domain/lookup.ts";
import type { ClientMessage } from "../lib/domain/protocol.ts";
import { providerById, providerLabel } from "../lib/domain/providers.ts";
import { activityFrom, emptyRoom, reduce } from "../lib/domain/reduce.ts";
import { initialRoom } from "../lib/domain/seed.ts";
import type {
  AgentSession,
  CredentialView,
  LiveCursorAgent,
  RoomEvent,
  RoomState,
  SessionSource,
  Snapshot,
  Task,
  TaskStatus,
  TokenScope,
  TokenSpend,
  TokenView,
  Triage,
  TurnRole,
} from "../lib/domain/types.ts";
import { createBridges } from "./bridges/index.ts";
import { completeWithGrok } from "./bridges/grok.ts";
import { parseGrokReport } from "./bridges/parse.ts";
import { cloudPromptFor, promptFor } from "./bridges/prompt.ts";
import { completeWithProvider } from "./bridges/providers.ts";
import { runWithSdkTools } from "./bridges/sdk.ts";
import type { AgentBridge, BridgeContext, Schedule } from "./bridges/types.ts";
import { createCursorClient, mergeLiveAgents, pullLiveAgents, type CursorClient } from "./cursor/client.ts";
import { turnsFromMessages, type CapturedTool, type ChatMessage } from "./llm-proxy.ts";
import { hashToken, mintRawToken, openSecret, resolveSecret, sealSecret } from "./secrets.ts";
import { createMemoryStore, type RoomStore, type StoredCredential, type StoredToken } from "./store.ts";

export type BoardRecord = {
  revision: number;
  state: RoomState;
  activity: Record<string, string>;
  seen: Record<string, number>;
  cursorOwners: Record<string, string>;
  tokenSpend?: TokenSpend;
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
  tokenSpend?: TokenSpend;
  secret?: string;
  cursorClient?: CursorClient | null;
  cursorPollMs?: number;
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
  /** Per-developer Cursor API keys — never included in snapshots or board sync. */
  const personCursorKeys = new Map<string, string>();
  /** Pull shared board state after long awaits (Grok Build create) so CAS does not wipe the assign. */
  let boardRefresh: (() => Promise<void>) | null = null;
  let state = options.replay?.length ? options.replay.reduce(reduce, emptyRoom()) : initialRoom();
  const activity = activityFrom(state);
  const seats = new Map<string, string>();
  const remoteSeen: Record<string, number> = {};
  const cursorOwners: Record<string, string> = {};
  let liveAgents: LiveCursorAgent[] = [];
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
  /** Proxy / in-app / ingest spend (deltas). Cursor Cloud usage is tracked separately. */
  const proxySpend: TokenSpend = { ...(options.tokenSpend ?? {}) };
  /** Absolute Grok Build usage totals per person from GET /v1/agents/{id}/usage. */
  const cursorSpend: TokenSpend = {};

  function mergedTokenSpend(): TokenSpend {
    const merged: TokenSpend = { ...proxySpend };
    for (const [personId, amount] of Object.entries(cursorSpend)) {
      merged[personId] = (merged[personId] ?? 0) + amount;
    }
    return merged;
  }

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
      tokenSpend: mergedTokenSpend(),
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
      event.type === "question" ||
      event.type === "email_linked"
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

  function addTokenSpend(personId: string, inputTokens: number | null | undefined, outputTokens: number | null | undefined): void {
    const delta = Math.max(0, (inputTokens ?? 0) + (outputTokens ?? 0));
    if (!delta) return;
    proxySpend[personId] = (proxySpend[personId] ?? 0) + delta;
    emit();
  }

  function cursorClientFor(personId: string): CursorClient | null {
    const key = personCursorKeys.get(personId);
    if (key) return createCursorClient(key);
    return sharedCursorClient;
  }

  function repositoryConfig(): { repositoryUrl: string | null; startingRef: string | null } {
    const repositoryUrl =
      options.env?.CLOUD_AGENT_REPOSITORY?.trim() || process.env.CLOUD_AGENT_REPOSITORY?.trim() || null;
    const startingRef =
      options.env?.CLOUD_AGENT_STARTING_REF?.trim() || process.env.CLOUD_AGENT_STARTING_REF?.trim() || null;
    return { repositoryUrl, startingRef };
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
    addTokenSpend(session.personId, input.inputTokens, input.outputTokens);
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

  async function assign(
    actorId: string,
    taskId: string,
    assigneeId: string,
    agentId: string | null,
    extra: string[] = [],
  ): Promise<Result> {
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

    // Person-only assign — no Grok Build call.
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

    const client = cursorClientFor(assigneeIds[0]!) ?? cursorClientFor(actorId) ?? sharedCursorClient;
    if (!client) {
      return {
        ok: false,
        message: launchNew
          ? "Connect a Cursor API key before launching a new Grok Build agent."
          : "Connect a Cursor API key so the task can be sent to Grok Build.",
      };
    }

    const prompt = cloudPromptFor(task, state.project.client, state.project.request);
    function failDispatch(message: string): Result {
      publishUpdate(actorId, null, taskId, message);
      return { ok: false, message };
    }
    let linkedId = agentId;
    let linkedName = liveAgents.find((agent) => agent.id === agentId)?.name ?? agentId;
    let linkedUrl: string | null = liveAgents.find((agent) => agent.id === agentId)?.url ?? null;
    let createdAgent: Awaited<ReturnType<CursorClient["createAgent"]>> | null = null;
    let followUpRun: Awaited<ReturnType<CursorClient["createRun"]>> | null = null;

    try {
      if (launchNew) {
        const { repositoryUrl, startingRef } = repositoryConfig();
        console.info("Grok Build createAgent", {
          taskId,
          assigneeId: assigneeIds[0],
          repositoryUrl: repositoryUrl ?? "(none)",
        });
        createdAgent = await client.createAgent({
          prompt,
          name: task.title.slice(0, 100),
          repositoryUrl,
          startingRef,
        });
        linkedId = createdAgent.agent.id;
        linkedName = createdAgent.agent.name || task.title;
        linkedUrl = createdAgent.agent.url || null;
        if (!linkedId.startsWith("bc-")) {
          return failDispatch("Grok Build failed: create returned no agent id. Check the Cursor API key permissions.");
        }
      } else {
        followUpRun = await client.createRun(agentId, prompt);
        linkedName = liveAgents.find((agent) => agent.id === agentId)?.name ?? agentId;
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "unknown error";
      console.error("Grok Build dispatch failed", detail);
      const message = detail.startsWith("Cursor ") ? detail : `Grok Build failed: ${detail}`;
      return failDispatch(message);
    }

    // Refresh shared board after the long Cursor call so a concurrent Redis write
    // cannot replaceBoard-away this assignment in the subsequent share push.
    if (boardRefresh) {
      try {
        await boardRefresh();
      } catch (error) {
        console.error("Board refresh after Grok Build failed", error instanceof Error ? error.message : "unknown");
      }
    }
    const taskNow = state.tasks.find((item) => item.id === taskId);
    if (!taskNow) return { ok: false, message: "That task is not on the board." };
    if (taskNow.status === "done") return { ok: false, message: "That task is already done." };

    if (launchNew && createdAgent) {
      cursorOwners[linkedId] = assigneeIds[0]!;
      liveAgents = mergeLiveAgents([
        liveAgents,
        [
          {
            id: linkedId,
            name: linkedName,
            status: createdAgent.agent.status || "ACTIVE",
            url: createdAgent.agent.url || `https://cursor.com/agents/${linkedId}`,
            createdAt: createdAgent.agent.createdAt || now(),
            updatedAt: createdAgent.agent.updatedAt || now(),
            latestRunId: createdAgent.run?.id ?? createdAgent.agent.latestRunId ?? null,
            runStatus: createdAgent.run?.status ?? "CREATING",
            runUpdatedAt: createdAgent.run?.updatedAt ?? createdAgent.agent.updatedAt ?? now(),
            ownerId: assigneeIds[0]!,
          },
        ],
      ]);
      startCursorPoll();
    } else if (followUpRun) {
      cursorOwners[agentId!] = cursorOwners[agentId!] ?? assigneeIds[0]!;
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
      if (taskNow.status === "up_next" || launchNew) {
        ctx.setStatus(taskId, "in_progress", actorId, launchNew ? "Started a Grok Build agent." : "Sent the task to Grok Build.");
      }
      if (launchNew) {
        publishUpdate(
          actorId,
          linkedId,
          taskId,
          `Grok Build agent ${linkedName} started${linkedUrl ? `: ${linkedUrl}` : "."}`,
        );
      } else if (followUpRun) {
        publishUpdate(actorId, agentId, taskId, `Grok Build run ${followUpRun.id} started (${followUpRun.status}).`);
      }
    });
    // Do not sync immediately — an in-flight list poll can wipe a brand-new agent
    // before Cursor's list endpoint includes it. The regular poll retains owned agents.
    return { ok: true };
  }

  async function refreshCursorUsage(
    batches: Array<{ client: CursorClient; agents: LiveCursorAgent[] }>,
  ): Promise<void> {
    const next: TokenSpend = {};
    for (const batch of batches) {
      for (const agent of batch.agents) {
        const ownerId = cursorOwners[agent.id] ?? agent.ownerId;
        if (!ownerId) continue;
        try {
          const usage = await batch.client.getUsage(agent.id);
          const total = usage.totalUsage.totalTokens;
          if (total > 0) next[ownerId] = (next[ownerId] ?? 0) + total;
        } catch {
          // Usage is best-effort; a single agent failure must not block the board sync.
        }
      }
    }
    for (const key of Object.keys(cursorSpend)) delete cursorSpend[key];
    Object.assign(cursorSpend, next);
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

  function requireManager(actorId: string): Result | null {
    const actor = state.people.find((person) => person.id === actorId);
    if (!canManage(actor)) return { ok: false, message: "Only the project manager can do that." };
    return null;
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

  function triageEmail(actorId: string, emailId: string, triage: Triage): Result {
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

  async function handle(socketId: string, message: ClientMessage): Promise<Result> {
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

  async function syncCursor(): Promise<void> {
    const epoch = ++syncEpoch;
    if (!hasCursorSources()) {
      liveAgents = [];
      for (const key of Object.keys(cursorSpend)) delete cursorSpend[key];
      cursorLastError = null;
      emit();
      return;
    }
    const batches: LiveCursorAgent[][] = [];
    const usageBatches: Array<{ client: CursorClient; agents: LiveCursorAgent[] }> = [];
    const errors: string[] = [];
    for (const [personId, key] of personCursorKeys) {
      try {
        const client = createCursorClient(key);
        const agents = await pullLiveAgents(client, cursorOwners, personId);
        batches.push(agents);
        usageBatches.push({ client, agents });
      } catch (error) {
        const who = state.people.find((person) => person.id === personId)?.name ?? personId;
        errors.push(`${who}: ${error instanceof Error ? error.message : "sync failed"}`);
      }
    }
    if (sharedCursorClient) {
      try {
        const agents = await pullLiveAgents(sharedCursorClient, cursorOwners, null);
        batches.push(agents);
        usageBatches.push({ client: sharedCursorClient, agents });
      } catch (error) {
        errors.push(`shared: ${error instanceof Error ? error.message : "sync failed"}`);
      }
    }
    if (epoch !== syncEpoch) return;
    const previous = liveAgents;
    liveAgents = mergeLiveAgents(batches);
    // Keep agents we launched or claimed until Cursor's list endpoint includes them.
    const retained = previous.filter((agent) => {
      if (liveAgents.some((item) => item.id === agent.id)) return false;
      if (cursorOwners[agent.id]) return true;
      return state.tasks.some((task) => task.agentId === agent.id && task.status !== "done");
    });
    if (retained.length > 0) liveAgents = mergeLiveAgents([liveAgents, retained]);
    await refreshCursorUsage([
      ...usageBatches,
      ...retained.map((agent) => {
        const ownerId = cursorOwners[agent.id] ?? agent.ownerId;
        const client = (ownerId && cursorClientFor(ownerId)) || sharedCursorClient;
        return client ? { client, agents: [agent] } : null;
      }).filter((item): item is { client: CursorClient; agents: LiveCursorAgent[] } => Boolean(item)),
    ]);
    if (epoch !== syncEpoch) return;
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
      tokenSpend: mergedTokenSpend(),
    };
  }

  function replaceBoard(
    nextState: RoomState,
    nextActivity: Record<string, string>,
    seen: Record<string, number>,
    nextOwners?: Record<string, string>,
    nextSpend?: TokenSpend,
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
    if (nextSpend) {
      for (const key of Object.keys(proxySpend)) delete proxySpend[key];
      Object.assign(proxySpend, nextSpend);
      for (const key of Object.keys(cursorSpend)) delete cursorSpend[key];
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
    setBoardRefresh(fn: (() => Promise<void>) | null) {
      boardRefresh = fn;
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
    flushed: () => tail,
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
