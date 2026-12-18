import type {
  AgentSession,
  CredentialView,
  Person,
  Project,
  RoomEvent,
  Task,
  TokenScope,
  Turn,
} from "../lib/domain/types.ts";
import type { SealedSecret } from "./secrets.ts";

export type StoredCredential = CredentialView &
  SealedSecret & {
    createdAt: string;
  };

export type StoredToken = {
  id: string;
  personId: string;
  name: string;
  tokenHash: string;
  scopes: TokenScope[];
  activeTaskId: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export type PendingQuestion = {
  id: string;
  projectId: string;
  taskId: string;
  sessionId: string | null;
  personId: string;
  body: string;
  choices: string[];
  status: "open" | "answered" | "cancelled";
  answer: string | null;
  answeredBy: string | null;
  answeredAt: string | null;
};

export type TurnInput = Omit<Turn, "id" | "seq"> & { id?: string };

export interface RoomStore {
  readonly kind: "memory" | "mongo";
  loadEvents(): Promise<RoomEvent[]>;
  appendEvent(event: RoomEvent): Promise<void>;
  loadSessions(): Promise<AgentSession[]>;
  saveSession(session: AgentSession): Promise<void>;
  appendTurn(turn: TurnInput): Promise<Turn>;
  listTurns(filter: { taskId?: string; personId?: string; sessionId?: string; limit?: number }): Promise<Turn[]>;
  loadCredentials(): Promise<StoredCredential[]>;
  saveCredential(credential: StoredCredential): Promise<void>;
  deleteCredential(id: string): Promise<void>;
  loadTokens(): Promise<StoredToken[]>;
  saveToken(token: StoredToken): Promise<void>;
  saveQuestion(question: PendingQuestion): Promise<void>;
  saveTasks(tasks: Task[]): Promise<void>;
  loadTasks(): Promise<Task[]>;
  saveProject(project: Project): Promise<void>;
  loadProject(): Promise<Project | null>;
  savePeople(people: Person[]): Promise<void>;
  loadPeople(): Promise<Person[]>;
  loadQuestions(): Promise<PendingQuestion[]>;
}

export function createMemoryStore(): RoomStore {
  const events: RoomEvent[] = [];
  const sessions: AgentSession[] = [];
  const turns: Turn[] = [];
  const credentials: StoredCredential[] = [];
  const tokens: StoredToken[] = [];
  const questions: PendingQuestion[] = [];
  let tasks: Task[] = [];
  let project: Project | null = null;
  let people: Person[] = [];
  const seq = new Map<string, number>();

  return {
    kind: "memory",
    async loadEvents() {
      return events.map((event) => ({ ...event }));
    },
    async appendEvent(event) {
      events.push({ ...event });
    },
    async loadSessions() {
      return sessions.map((session) => ({ ...session }));
    },
    async saveSession(session) {
      const index = sessions.findIndex((item) => item.id === session.id);
      if (index === -1) sessions.push({ ...session });
      else sessions[index] = { ...session };
    },
    async appendTurn(input) {
      const next = (seq.get(input.sessionId) ?? 0) + 1;
      seq.set(input.sessionId, next);
      const turn: Turn = { ...input, id: input.id ?? `turn-${input.sessionId}-${next}`, seq: next };
      turns.push(turn);
      return { ...turn };
    },
    async listTurns(filter) {
      const limit = filter.limit ?? 200;
      return turns
        .filter((turn) => {
          if (filter.taskId && turn.taskId !== filter.taskId) return false;
          if (filter.personId && turn.personId !== filter.personId) return false;
          if (filter.sessionId && turn.sessionId !== filter.sessionId) return false;
          return true;
        })
        .slice(-limit)
        .map((turn) => ({ ...turn }));
    },
    async loadCredentials() {
      return credentials.map((item) => ({ ...item }));
    },
    async saveCredential(credential) {
      const index = credentials.findIndex((item) => item.id === credential.id);
      if (index === -1) credentials.push({ ...credential });
      else credentials[index] = { ...credential };
    },
    async deleteCredential(id) {
      const index = credentials.findIndex((item) => item.id === id);
      if (index !== -1) credentials.splice(index, 1);
    },
    async loadTokens() {
      return tokens.map((token) => ({ ...token, scopes: [...token.scopes] }));
    },
    async saveToken(token) {
      const index = tokens.findIndex((item) => item.id === token.id);
      if (index === -1) tokens.push({ ...token, scopes: [...token.scopes] });
      else tokens[index] = { ...token, scopes: [...token.scopes] };
    },
    async saveQuestion(question) {
      const index = questions.findIndex((item) => item.id === question.id);
      if (index === -1) questions.push({ ...question, choices: [...question.choices] });
      else questions[index] = { ...question, choices: [...question.choices] };
    },
    async saveTasks(next) {
      tasks = next.map((task) => ({ ...task, assigneeIds: [...task.assigneeIds] }));
    },
    async loadTasks() {
      return tasks.map((task) => ({ ...task, assigneeIds: [...task.assigneeIds] }));
    },
    async saveProject(next) {
      project = { ...next };
    },
    async loadProject() {
      return project ? { ...project } : null;
    },
    async savePeople(next) {
      people = next.map((person) => ({ ...person }));
    },
    async loadPeople() {
      return people.map((person) => ({ ...person }));
    },
    async loadQuestions() {
      return questions.map((question) => ({ ...question, choices: [...question.choices] }));
    },
  };
}
