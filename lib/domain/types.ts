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
  | "credential_set"
  | "email_linked"
  | "email_triaged";

export type TaskStatus = "up_next" | "in_progress" | "needs_input" | "done";

export type PersonRole = "admin" | "pm" | "developer";

export type Triage = "feedback" | "bug" | "change" | "question" | "fyi";

/** Every coding agent in the room runs on Grok Build (cloud). */
export type AgentRuntime = "grok_build";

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
  /** Same id as sessionId. Stored under the spec name on roomEvents. */
  agentSessionId?: string;
  assigneeIds?: string[];
  emailId?: string;
  triage?: Triage;
  payload?: unknown;
};

export type Project = {
  id: string;
  name: string;
  client: string;
  request: string;
  createdAt: string;
  /** Soft token budget for the whole Lindenhof project. */
  tokenLimit: number;
};

export type Membership = {
  projectId: string;
  role: PersonRole;
};

export type Person = {
  id: string;
  name: string;
  role: PersonRole;
  email: string | null;
  memberships: Membership[];
  /** Soft per-developer token budget. */
  tokenLimit: number;
};

export type Mailbox = {
  id: string;
  address: string;
  label: string;
};

export type Email = {
  id: string;
  threadId: string;
  subject: string;
  body: string;
  from: string;
  mailboxId: string;
  at: string;
  triage: Triage | null;
  taskId: string | null;
  hintAssigneeId: string | null;
  hint: string;
};

export type Agent = {
  id: string;
  name: string;
  ownerId: string;
  runtime: AgentRuntime;
  /** Optional deep link into the Grok Build / Cursor Cloud agent run. */
  runUrl?: string | null;
};

export type Task = {
  id: string;
  title: string;
  assigneeId: string | null;
  assigneeIds: string[];
  agentId: string | null;
  status: TaskStatus;
  projectId: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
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
  mailboxes: Mailbox[];
  emails: Email[];
  events: RoomEvent[];
};

/** Per-person token spend shown in Budget (seed + live turns). */
export type TokenSpend = Record<string, number>;

export type Presence = {
  personId: string;
  online: boolean;
};

/** Live Cloud Agent from Cursor's API (bc-…). */
export type LiveCursorAgent = {
  id: string;
  name: string;
  status: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  latestRunId: string | null;
  runStatus: string | null;
  runUpdatedAt: string | null;
  /** Developer who owns this Grok Build agent in Zelezo. */
  ownerId: string | null;
};

export type Snapshot = RoomState & {
  activity: Record<string, string>;
  presence: Presence[];
  sessions: AgentSession[];
  credentials: CredentialView[];
  tokens: TokenView[];
  /** Tokens used so far per person (seed baseline + logged model turns). */
  tokenSpend: TokenSpend;
  /** Aggregated live pull from each developer's connected Cursor API key (and optional shared key). */
  liveAgents: LiveCursorAgent[];
  cursorSync: {
    /** True if any developer key or shared CLOUD_AGENTS_API_KEY is connected. */
    configured: boolean;
    /** personIds who have connected their own Cursor API key (keys never leave the server). */
    connectedPersonIds: string[];
    lastError: string | null;
    lastSyncedAt: string | null;
  };
};
