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

export type PersonRole = "admin" | "pm" | "developer";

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
  payload?: unknown;
};

export type Project = {
  id: string;
  name: string;
  client: string;
  request: string;
  createdAt: string;
};

export type Membership = {
  projectId: string;
  role: PersonRole;
};

export type Person = {
  /** User UUID. This is what gets assigned to a task. */
  id: string;
  name: string;
  role: PersonRole;
  email: string | null;
  memberships: Membership[];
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
  /** Task UUID. */
  id: string;
  title: string;
  /** First assigned user UUID. */
  assigneeId: string | null;
  /** User UUIDs assigned to this task. */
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
  events: RoomEvent[];
};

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

/** Spend, limit, and token use for one connected Cursor API key. */
export type CursorAccountBudget = {
  /** Null is the optional shared team key. */
  personId: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
  /** Current and archived agents whose usage was summed. */
  agentCount: number;
  archivedAgentCount: number;
  /** Charged US cents across those agents. Null when usage responses omitted cost. */
  chargedCents: number | null;
  /** On-demand spend in US cents for the current cycle. Null when POST /teams/spend did not return this account. */
  spendCents: number | null;
  /** Included plus on-demand spend in US cents. */
  overallSpendCents: number | null;
  /** Enforced per-user limit in US dollars. Null when this account has no limit, or the key could not read one. */
  limitDollars: number | null;
  /** Why the dollar limit is missing. Null when spend was read. */
  moneyNote: string | null;
  error: string | null;
};

/** Whether the Cursor key stored on a user document can be opened and accepted by Cursor. */
export type CursorKeyStatus = {
  personId: string;
  state: "missing" | "unreadable" | "healthy" | "invalid";
  detail: string | null;
};

export type Snapshot = RoomState & {
  activity: Record<string, string>;
  presence: Presence[];
  sessions: AgentSession[];
  credentials: CredentialView[];
  tokens: TokenView[];
  /** Aggregated live pull from each developer's connected Cursor API key (and optional shared key). */
  liveAgents: LiveCursorAgent[];
  /** Spend, limits, and token use pulled from each connected Cursor account (one row per API key). */
  cursorUsage: {
    accounts: CursorAccountBudget[];
    lastSyncedAt: string | null;
  };
  cursorSync: {
    /** True if any developer key or shared CLOUD_AGENTS_API_KEY is connected. */
    configured: boolean;
    /** personIds who have a Cursor API key loaded from their user document (keys never leave the server). */
    connectedPersonIds: string[];
    /** Existence and health of each saved key. The plaintext never leaves the server. */
    keys: CursorKeyStatus[];
    lastError: string | null;
    lastSyncedAt: string | null;
  };
};
