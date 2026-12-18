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
    projectId: string | null;
    createdAt: string;
    rotatedAt: string | null;
  };

export type StoredToken = {
  id: string;
  personId: string;
  name: string;
  tokenHash: string;
  scopes: TokenScope[];
  activeTaskId: string | null;
  createdAt: string;
  expiresAt: string | null;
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

export type TurnPage = {
  turns: Turn[];
  nextCursor: string | null;
};

export type TurnQuery = {
  taskId?: string;
  personId?: string;
  sessionId?: string;
  limit?: number;
  before?: string;
};

export interface RoomStore {
  readonly kind: "memory" | "mongo";
  loadEvents(): Promise<RoomEvent[]>;
  appendEvent(event: RoomEvent): Promise<void>;
  loadSessions(): Promise<AgentSession[]>;
  saveSession(session: AgentSession): Promise<void>;
  appendTurn(turn: TurnInput): Promise<Turn>;
  listTurns(filter: TurnQuery): Promise<TurnPage>;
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
  /** Sealed Cursor API keys, one per person. The plaintext never leaves the server process. */
  loadCursorKeys(): Promise<Array<{ personId: string } & SealedSecret>>;
  saveCursorKey(personId: string, sealed: SealedSecret | null): Promise<void>;
  /** Cursor agent id to the user who claimed it. */
  loadCursorClaims(): Promise<Record<string, string>>;
  saveCursorClaims(owners: Record<string, string>): Promise<void>;
}

export { createMemoryStore } from "./documents.ts";
