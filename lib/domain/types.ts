export type EventType =
  | "client_request"
  | "task_created"
  | "task_assigned"
  | "status_changed"
  | "agent_update"
  | "question"
  | "answer"
  | "session_started"
  | "session_ended"
  | "credential_set";

export type TaskStatus = "up_next" | "in_progress" | "needs_input" | "done";

export type RoomEvent = {
  id: string;
  type: EventType;
  at: string;
  projectId: string;
  actorId: string;
  body: string;
  taskId?: string;
  agentId?: string | null;
  personId?: string;
  status?: TaskStatus;
  choices?: string[];
  questionId?: string;
  sessionId?: string;
  assigneeIds?: string[];
};

export type Project = {
  id: string;
  name: string;
  client: string;
  request: string;
};

export type PersonRole = "pm" | "developer";

export type Person = {
  id: string;
  name: string;
  role: PersonRole;
};

export type AgentRuntime = "grok" | "claude" | "opencode";

export type Agent = {
  id: string;
  name: string;
  ownerId: string;
  runtime: AgentRuntime;
};

export type Task = {
  id: string;
  title: string;
  assigneeId: string | null;
  assigneeIds: string[];
  agentId: string | null;
  status: TaskStatus;
};

export type Question = {
  id: string;
  taskId: string;
  agentId: string;
  personId: string;
  body: string;
  choices: string[];
  answer: string | null;
  answeredBy: string | null;
  sessionId: string | null;
};

export type SessionSource = "in_app" | "proxy" | "hook" | "mcp" | "mock";

export type SessionStatus = "running" | "waiting_input" | "done" | "error";

export type AgentSession = {
  id: string;
  projectId: string;
  taskId: string;
  personId: string;
  agentId: string | null;
  source: SessionSource;
  provider: string;
  model: string;
  status: SessionStatus;
  startedAt: string;
  endedAt: string | null;
  lastActivityAt: string;
};

export type TurnRole = "system" | "user" | "assistant" | "tool";

export type Turn = {
  id: string;
  sessionId: string;
  projectId: string;
  taskId: string;
  personId: string;
  seq: number;
  role: TurnRole;
  content: string;
  toolName: string | null;
  toolCallId: string | null;
  toolArgs: unknown;
  toolResult: unknown;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  createdAt: string;
};

export type CredentialView = {
  id: string;
  ownerPersonId: string | null;
  provider: string;
  label: string;
  defaultModel: string;
  baseUrl: string | null;
};

export type TokenScope = "mcp" | "proxy" | "ingest" | "read";

export type TokenView = {
  id: string;
  personId: string;
  name: string;
  scopes: TokenScope[];
  activeTaskId: string | null;
  revoked: boolean;
};

export type RoomState = {
  project: Project;
  people: Person[];
  agents: Agent[];
  tasks: Task[];
  questions: Question[];
  events: RoomEvent[];
};

export type Presence = {
  personId: string;
  online: boolean;
};

export type Snapshot = RoomState & {
  activity: Record<string, string>;
  presence: Presence[];
  sessions: AgentSession[];
  credentials: CredentialView[];
  tokens: TokenView[];
};
