import { mapTaskId, mapUserId } from "../lib/domain/ids.ts";
import type { AgentSession, Person, Project, RoomEvent, Task, Turn } from "../lib/domain/types.ts";
import type { SealedSecret } from "./secrets.ts";
import type { PendingQuestion, RoomStore, StoredCredential, StoredToken, TurnInput, TurnPage, TurnQuery } from "./store.ts";

/** Sign-in session stored on the user it belongs to. The browser only keeps the session id. */
export type UserSession = {
  id: string;
  kind: "admin" | "user";
  personId: string;
  githubLogin: string | null;
  expiresAt: number;
};

/** One person. Keys, tokens, GitHub login, Cursor claims, and sessions live on this document. */
export type UserDocument = {
  _id: string;
  name: string;
  role: Person["role"];
  email: string | null;
  githubLogin: string | null;
  memberships: Person["memberships"];
  credentials: StoredCredential[];
  tokens: StoredToken[];
  cursorKey: SealedSecret | null;
  cursorAgentIds: string[];
  sessions: UserSession[];
};

/**
 * LLM transcript for one user on one task.
 * The user UUID is the assignment key; `logs` is that pair's model transcript.
 */
export type TaskParticipant = {
  userId: string;
  sessions: AgentSession[];
  logs: Turn[];
};

/** One task. Assignees are user UUIDs, and each assignee's logs are embedded here. */
export type TaskDocument = {
  _id: string;
  projectId: string;
  title: string;
  status: Task["status"];
  agentId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  assigneeIds: string[];
  participants: TaskParticipant[];
  questions: PendingQuestion[];
};

/** The board. The event log is part of the project document. */
export type ProjectDocument = {
  _id: string;
  name: string;
  client: string;
  request: string;
  createdAt: string;
  events: RoomEvent[];
  sharedCredentials: StoredCredential[];
};

export type DocumentDatabase = {
  users: Map<string, UserDocument>;
  tasks: Map<string, TaskDocument>;
  project: ProjectDocument | null;
};

export type RelationalDump = {
  people: Person[];
  tasks: Task[];
  turns: Turn[];
  sessions: AgentSession[];
  events: RoomEvent[];
  credentials: StoredCredential[];
  tokens: StoredToken[];
  questions: PendingQuestion[];
  project: Project | null;
};

export function createDocumentDatabase(): DocumentDatabase {
  return { users: new Map(), tasks: new Map(), project: null };
}

export function asArray<T>(value: readonly T[] | null | undefined): T[] {
  return Array.isArray(value) ? [...value] : [];
}

/** Sessions embedded on a task. A legacy row may have no `participants` array. */
export function sessionsFrom(doc: { participants?: readonly { sessions?: readonly AgentSession[] | null }[] | null }): AgentSession[] {
  return asArray(doc.participants).flatMap((participant) => asArray(participant.sessions).map((session) => ({ ...session })));
}

function cloneCredential(credential: StoredCredential): StoredCredential {
  return { ...credential };
}

function cloneToken(token: StoredToken): StoredToken {
  return { ...token, scopes: [...token.scopes] };
}

function cloneQuestion(question: PendingQuestion): PendingQuestion {
  return { ...question, choices: [...question.choices] };
}

function cloneParticipant(participant: TaskParticipant): TaskParticipant {
  return {
    userId: participant.userId,
    sessions: asArray(participant.sessions).map((session) => ({ ...session })),
    logs: asArray(participant.logs).map((log) => ({ ...log })),
  };
}

function copyTurn(turn: Turn): Turn {
  return { ...turn };
}

export function emptyTask(input: { id: string; projectId: string; at: string }): TaskDocument {
  return {
    _id: input.id,
    projectId: input.projectId,
    title: "",
    status: "up_next",
    agentId: null,
    createdBy: null,
    createdAt: input.at,
    updatedAt: input.at,
    assigneeIds: [],
    participants: [],
    questions: [],
  };
}

export function ensureParticipant(participants: TaskParticipant[], userId: string): TaskParticipant {
  const found = participants.find((participant) => participant.userId === userId);
  if (found) return found;
  const created: TaskParticipant = { userId, sessions: [], logs: [] };
  participants.push(created);
  return created;
}

function ensureTask(db: DocumentDatabase, taskId: string, projectId: string, at: string): TaskDocument {
  const existing = db.tasks.get(taskId);
  if (existing) return existing;
  const created = emptyTask({ id: taskId, projectId, at });
  db.tasks.set(taskId, created);
  return created;
}

export function ensureProject(db: DocumentDatabase, id: string, at: string): ProjectDocument {
  if (!db.project) {
    db.project = {
      _id: id,
      name: "",
      client: "",
      request: "",
      createdAt: at,
      events: [],
      sharedCredentials: [],
    };
  }
  return db.project;
}

export function toTask(doc: TaskDocument): Task {
  const assigneeIds = asArray(doc.assigneeIds);
  return {
    id: doc._id,
    title: doc.title ?? "",
    assigneeIds,
    assigneeId: assigneeIds[0] ?? null,
    agentId: doc.agentId,
    status: doc.status,
    projectId: doc.projectId,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function mergeTask(existing: TaskDocument | null, task: Task): TaskDocument {
  const assigneeIds = [...new Set(task.assigneeIds.length ? task.assigneeIds : task.assigneeId ? [task.assigneeId] : [])];
  const participants = asArray(existing?.participants).map(cloneParticipant);
  for (const userId of assigneeIds) ensureParticipant(participants, userId);
  return {
    _id: task.id,
    projectId: task.projectId,
    title: task.title,
    status: task.status,
    agentId: task.agentId,
    createdBy: task.createdBy,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    assigneeIds,
    participants,
    questions: asArray(existing?.questions).map(cloneQuestion),
  };
}

export function pushLog(doc: TaskDocument, input: TurnInput): Turn {
  const participant = ensureParticipant(doc.participants, input.personId);
  const seq =
    participant.logs.filter((log) => log.sessionId === input.sessionId).reduce((max, log) => Math.max(max, log.seq), 0) + 1;
  const turn: Turn = {
    ...input,
    id: input.id ?? `turn-${input.sessionId}-${seq}`,
    seq,
  };
  participant.logs.push(turn);
  return turn;
}

export function insertLog(doc: TaskDocument, turn: Turn): void {
  const participant = ensureParticipant(doc.participants, turn.personId);
  if (participant.logs.some((log) => log.id === turn.id)) return;
  participant.logs.push({ ...turn });
  participant.logs.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.seq - b.seq);
}

export function putSession(doc: TaskDocument, session: AgentSession): void {
  const participant = ensureParticipant(doc.participants, session.personId);
  const copy = { ...session };
  const index = participant.sessions.findIndex((item) => item.id === session.id);
  if (index === -1) participant.sessions.push(copy);
  else participant.sessions[index] = copy;
}

export function putQuestion(doc: TaskDocument, question: PendingQuestion): void {
  const copy = cloneQuestion(question);
  const index = doc.questions.findIndex((item) => item.id === question.id);
  if (index === -1) doc.questions.push(copy);
  else doc.questions[index] = copy;
}

export function appendEvent(db: DocumentDatabase, event: RoomEvent): void {
  const project = ensureProject(db, event.projectId, event.at);
  if (project.events.some((item) => item.id === event.id)) return;
  project.events.push({ ...event });
}

export function saveProject(db: DocumentDatabase, project: Project): void {
  db.project = {
    _id: project.id,
    name: project.name,
    client: project.client,
    request: project.request,
    createdAt: project.createdAt,
    events: db.project?.events.map((event) => ({ ...event })) ?? [],
    sharedCredentials: db.project?.sharedCredentials.map(cloneCredential) ?? [],
  };
}

export function savePeople(db: DocumentDatabase, people: Person[]): void {
  const next = new Map<string, UserDocument>();
  for (const person of people) {
    const existing = db.users.get(person.id);
    next.set(person.id, {
      _id: person.id,
      name: person.name,
      role: person.role,
      email: person.email,
      githubLogin: existing?.githubLogin ?? null,
      memberships: person.memberships.map((membership) => ({ ...membership })),
      credentials: existing?.credentials.map(cloneCredential) ?? [],
      tokens: existing?.tokens.map(cloneToken) ?? [],
      cursorKey: existing?.cursorKey ? { ...existing.cursorKey } : null,
      cursorAgentIds: asArray(existing?.cursorAgentIds),
      sessions: asArray(existing?.sessions).map((session) => ({ ...session })),
    });
  }
  db.users = next;
}

export function saveTaskList(db: DocumentDatabase, tasks: Task[]): void {
  const next = new Map<string, TaskDocument>();
  for (const task of tasks) next.set(task.id, mergeTask(db.tasks.get(task.id) ?? null, task));
  db.tasks = next;
}

function dropCredential(db: DocumentDatabase, id: string): void {
  for (const user of db.users.values()) {
    user.credentials = user.credentials.filter((credential) => credential.id !== id);
  }
  if (db.project) db.project.sharedCredentials = db.project.sharedCredentials.filter((credential) => credential.id !== id);
}

function emptyUser(id: string): UserDocument {
  return {
    _id: id,
    name: "",
    role: "developer",
    email: null,
    githubLogin: null,
    memberships: [],
    credentials: [],
    tokens: [],
    cursorKey: null,
    cursorAgentIds: [],
    sessions: [],
  };
}

export function putCredential(db: DocumentDatabase, credential: StoredCredential): void {
  dropCredential(db, credential.id);
  const copy = cloneCredential(credential);
  if (credential.ownerPersonId) {
    const user = db.users.get(credential.ownerPersonId) ?? emptyUser(credential.ownerPersonId);
    user.credentials.push(copy);
    db.users.set(user._id, user);
    return;
  }
  const project = ensureProject(db, credential.projectId ?? "lindenhof", credential.createdAt);
  project.sharedCredentials.push(copy);
}

export function removeCredential(db: DocumentDatabase, id: string): void {
  dropCredential(db, id);
}

function dropToken(db: DocumentDatabase, id: string): void {
  for (const user of db.users.values()) {
    user.tokens = user.tokens.filter((token) => token.id !== id);
  }
}

export function putToken(db: DocumentDatabase, token: StoredToken): void {
  dropToken(db, token.id);
  const user = db.users.get(token.personId) ?? emptyUser(token.personId);
  user.tokens.push(cloneToken(token));
  db.users.set(user._id, user);
}

export function pageLogs(docs: TaskDocument[], filter: TurnQuery): TurnPage {
  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 500);
  const matched: Turn[] = [];
  for (const doc of docs) {
    if (filter.taskId && doc._id !== filter.taskId) continue;
    for (const participant of asArray(doc.participants)) {
      if (filter.personId && participant.userId !== filter.personId) continue;
      for (const log of asArray(participant.logs)) {
        if (filter.sessionId && log.sessionId !== filter.sessionId) continue;
        matched.push(log);
      }
    }
  }
  matched.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.seq - b.seq);
  const cursor = filter.before ? matched.find((turn) => turn.id === filter.before) : undefined;
  const older = cursor
    ? matched.filter(
        (turn) => turn.createdAt < cursor.createdAt || (turn.createdAt === cursor.createdAt && turn.seq < cursor.seq),
      )
    : matched;
  const page = older.slice(-limit);
  const nextCursor = older.length > page.length ? (page[0]?.id ?? null) : null;
  return { turns: page.map(copyTurn), nextCursor };
}

function mapEvent(event: RoomEvent): RoomEvent {
  return {
    ...event,
    actorId: mapUserId(event.actorId),
    taskId: event.taskId ? mapTaskId(event.taskId) : undefined,
    personId: event.personId ? mapUserId(event.personId) : undefined,
    assigneeIds: event.assigneeIds?.map(mapUserId),
  };
}

/** Fold the old per-collection snapshot into user, task, and project documents. */
export function documentsFromRelational(dump: RelationalDump): DocumentDatabase {
  const db = createDocumentDatabase();
  const projectId = dump.project?.id ?? dump.events[0]?.projectId ?? "lindenhof";
  db.project = {
    _id: projectId,
    name: dump.project?.name ?? "",
    client: dump.project?.client ?? "",
    request: dump.project?.request ?? "",
    createdAt: dump.project?.createdAt ?? dump.events[0]?.at ?? new Date(0).toISOString(),
    events: [],
    sharedCredentials: [],
  };
  for (const event of dump.events) appendEvent(db, mapEvent(event));
  for (const person of dump.people) {
    const id = mapUserId(person.id);
    db.users.set(id, {
      _id: id,
      name: person.name,
      role: person.role,
      email: person.email,
      githubLogin: null,
      memberships: person.memberships.map((membership) => ({ ...membership })),
      credentials: [],
      tokens: [],
      cursorKey: null,
      cursorAgentIds: [],
      sessions: [],
    });
  }
  for (const task of dump.tasks) {
    const id = mapTaskId(task.id);
    const assigneeIds = (task.assigneeIds.length ? task.assigneeIds : task.assigneeId ? [task.assigneeId] : []).map(mapUserId);
    db.tasks.set(
      id,
      mergeTask(null, {
        ...task,
        id,
        assigneeId: assigneeIds[0] ?? null,
        assigneeIds,
        createdBy: task.createdBy ? mapUserId(task.createdBy) : null,
      }),
    );
  }
  for (const session of dump.sessions) {
    const taskKey = mapTaskId(session.taskId);
    const personId = mapUserId(session.personId);
    putSession(ensureTask(db, taskKey, session.projectId, session.startedAt), { ...session, taskId: taskKey, personId });
  }
  for (const turn of [...dump.turns].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.seq - b.seq)) {
    const taskKey = mapTaskId(turn.taskId);
    insertLog(ensureTask(db, taskKey, turn.projectId, turn.createdAt), {
      ...turn,
      taskId: taskKey,
      personId: mapUserId(turn.personId),
    });
  }
  for (const question of dump.questions) {
    const taskKey = mapTaskId(question.taskId);
    putQuestion(ensureTask(db, taskKey, question.projectId, question.answeredAt ?? new Date(0).toISOString()), {
      ...question,
      taskId: taskKey,
      personId: mapUserId(question.personId),
      answeredBy: question.answeredBy ? mapUserId(question.answeredBy) : null,
    });
  }
  for (const credential of dump.credentials) {
    putCredential(db, {
      ...credential,
      ownerPersonId: credential.ownerPersonId ? mapUserId(credential.ownerPersonId) : null,
    });
  }
  for (const token of dump.tokens) {
    putToken(db, {
      ...token,
      personId: mapUserId(token.personId),
      activeTaskId: token.activeTaskId ? mapTaskId(token.activeTaskId) : null,
    });
  }
  return db;
}

function personFrom(user: UserDocument): Person {
  return {
    id: user._id,
    name: user.name,
    role: user.role,
    email: user.email,
    memberships: asArray(user.memberships).map((membership) => ({ ...membership })),
  };
}

export function writeCursorKey(db: DocumentDatabase, personId: string, sealed: SealedSecret | null): void {
  const user = db.users.get(personId) ?? emptyUser(personId);
  user.cursorKey = sealed ? { ...sealed } : null;
  db.users.set(personId, user);
}

export function readCursorKeys(db: DocumentDatabase): Array<{ personId: string } & SealedSecret> {
  const keys: Array<{ personId: string } & SealedSecret> = [];
  for (const user of db.users.values()) {
    if (!user.cursorKey) continue;
    keys.push({ personId: user._id, ...user.cursorKey });
  }
  return keys;
}

export function readCursorClaims(db: DocumentDatabase): Record<string, string> {
  const owners: Record<string, string> = {};
  for (const user of db.users.values()) {
    for (const agentId of asArray(user.cursorAgentIds)) owners[agentId] = user._id;
  }
  return owners;
}

export function writeCursorClaims(db: DocumentDatabase, owners: Record<string, string>): void {
  const byPerson = new Map<string, string[]>();
  for (const [agentId, personId] of Object.entries(owners)) {
    const list = byPerson.get(personId) ?? [];
    list.push(agentId);
    byPerson.set(personId, list);
  }
  for (const user of db.users.values()) user.cursorAgentIds = byPerson.get(user._id) ?? [];
  for (const [personId, agentIds] of byPerson) {
    if (db.users.has(personId)) continue;
    const user = emptyUser(personId);
    user.cursorAgentIds = agentIds;
    db.users.set(personId, user);
  }
}

export function createMemoryStore(): RoomStore {
  const db = createDocumentDatabase();
  return {
    kind: "memory",
    async loadEvents() {
      return db.project?.events.map((event) => ({ ...event })) ?? [];
    },
    async appendEvent(event) {
      appendEvent(db, event);
    },
    async loadSessions() {
      return [...db.tasks.values()].flatMap((task) => sessionsFrom(task));
    },
    async saveSession(session) {
      putSession(ensureTask(db, session.taskId, session.projectId, session.startedAt), session);
    },
    async appendTurn(input) {
      return copyTurn(pushLog(ensureTask(db, input.taskId, input.projectId, input.createdAt), input));
    },
    async listTurns(filter) {
      return pageLogs([...db.tasks.values()], filter);
    },
    async loadCredentials() {
      const owned = [...db.users.values()].flatMap((user) => user.credentials.map(cloneCredential));
      const shared = db.project?.sharedCredentials.map(cloneCredential) ?? [];
      return [...owned, ...shared];
    },
    async saveCredential(credential) {
      putCredential(db, credential);
    },
    async deleteCredential(id) {
      removeCredential(db, id);
    },
    async loadTokens() {
      return [...db.users.values()].flatMap((user) => user.tokens.map(cloneToken));
    },
    async saveToken(token) {
      putToken(db, token);
    },
    async saveQuestion(question) {
      putQuestion(ensureTask(db, question.taskId, question.projectId, question.answeredAt ?? new Date(0).toISOString()), question);
    },
    async saveTasks(tasks) {
      saveTaskList(db, tasks);
    },
    async loadTasks() {
      return [...db.tasks.values()].map(toTask);
    },
    async saveProject(project) {
      saveProject(db, project);
    },
    async loadProject() {
      if (!db.project) return null;
      return {
        id: db.project._id,
        name: db.project.name,
        client: db.project.client,
        request: db.project.request,
        createdAt: db.project.createdAt,
      };
    },
    async savePeople(people) {
      savePeople(db, people);
    },
    async loadPeople() {
      return [...db.users.values()].filter((user) => user.name.length > 0).map(personFrom);
    },
    async loadQuestions() {
      return [...db.tasks.values()].flatMap((task) => task.questions.map(cloneQuestion));
    },
    async loadCursorKeys() {
      return readCursorKeys(db);
    },
    async saveCursorKey(personId, sealed) {
      writeCursorKey(db, personId, sealed);
    },
    async loadCursorClaims() {
      return readCursorClaims(db);
    },
    async saveCursorClaims(owners) {
      writeCursorClaims(db, owners);
    },
  };
}
