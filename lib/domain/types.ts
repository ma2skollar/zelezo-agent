export type EventType =
  | "client_request"
  | "task_created"
  | "task_assigned"
  | "status_changed"
  | "agent_update"
  | "question"
  | "answer";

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
};

export type Project = {
  id: string;
  name: string;
  client: string;
  request: string;
};

export type Person = {
  id: string;
  name: string;
  role: PersonRole;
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

/** Live Cloud Agent from Cursor's API (bc-…), not the demo Lindenhof bridges. */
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
