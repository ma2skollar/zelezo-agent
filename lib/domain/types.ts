export type EventType =
  | "client_request"
  | "task_created"
  | "task_assigned"
  | "status_changed"
  | "agent_update"
  | "question"
  | "answer"
  | "email_linked"
  | "email_triaged";

export type TaskStatus = "up_next" | "in_progress" | "needs_input" | "done";

export type Role = "admin" | "pm" | "developer";

export type Triage = "feedback" | "bug" | "change" | "question" | "fyi";

export type PullStatus = "draft" | "open" | "merged";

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
  emailId?: string;
  triage?: Triage;
  tokens?: number;
};

export type Project = {
  id: string;
  name: string;
  client: string;
  request: string;
  tokenLimit: number;
};

export type Person = {
  id: string;
  name: string;
  role: Role;
  tokenLimit: number;
};

export type Agent = {
  id: string;
  name: string;
  ownerId: string;
  runId: string;
  runUrl: string;
  runStartedAt: string | null;
  runPausedAt: string | null;
  tokens: number;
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

export type PullRequest = {
  id: string;
  title: string;
  status: PullStatus;
  authorId: string;
  taskId: string;
  agentId: string | null;
  url: string;
};

export type RoomState = {
  project: Project;
  people: Person[];
  agents: Agent[];
  tasks: Task[];
  questions: Question[];
  mailboxes: Mailbox[];
  emails: Email[];
  pullRequests: PullRequest[];
  events: RoomEvent[];
};

export type Presence = {
  personId: string;
  online: boolean;
};

export type Snapshot = RoomState & {
  activity: Record<string, string>;
  presence: Presence[];
};
