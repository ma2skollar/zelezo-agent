import type { AgentSession, LiveCursorAgent, Question, RoomEvent, SessionStatus, Task, Turn } from "./types.ts";

/**
 * What a tile should show.
 *
 * Finished is already stored, in two places:
 * - An in-app, proxy, or hook session sets `AgentSession.status` to `"done"`
 *   (and `endedAt`) when the model reports done or the session is closed.
 * - A live Cursor agent stores it on the latest Cloud Agents run:
 *   `runStatus === "FINISHED"` (also `"CANCELLED"` and `"EXPIRED"`).
 *
 * Working is a session `"running"`, or a run `"RUNNING"`, `"CREATING"`, or
 * `"WAITING_FOR_BACKGROUND_WORK"`. Waiting for a person is a session
 * `"waiting_input"`, an unanswered question, or a task in `needs_input`.
 * Background work is still the agent working, so it stays three dots.
 */
export type WorkSignal = "working" | "waiting" | "finished" | "error" | "idle";

export function sessionSignal(status: SessionStatus): WorkSignal {
  switch (status) {
    case "running":
      return "working";
    case "waiting_input":
      return "waiting";
    case "done":
      return "finished";
    case "error":
      return "error";
  }
}

export function liveRunSignal(agent: Pick<LiveCursorAgent, "status" | "runStatus">): WorkSignal {
  switch (agent.runStatus) {
    case "RUNNING":
    case "CREATING":
    case "WAITING_FOR_BACKGROUND_WORK":
      return "working";
    case "ERROR":
      return "error";
    case "FINISHED":
    case "CANCELLED":
    case "EXPIRED":
      return "finished";
    default:
      return agent.status === "ACTIVE" ? "working" : "idle";
  }
}

/** Waiting and working outrank a finished sibling. Finished outranks idle. */
export function combineSignals(signals: WorkSignal[]): WorkSignal {
  if (signals.includes("waiting")) return "waiting";
  if (signals.includes("working")) return "working";
  if (signals.includes("error")) return "error";
  if (signals.includes("finished")) return "finished";
  return "idle";
}

function openOnTask(questions: Question[], taskId: string): Question[] {
  return questions.filter((question) => question.taskId === taskId && question.answer === null);
}

export function taskSignal(
  task: Task,
  sessions: AgentSession[],
  questions: Question[],
  liveAgents: LiveCursorAgent[],
): WorkSignal {
  const taskSessions = sessions.filter((session) => session.taskId === task.id);
  const signals: WorkSignal[] = [];
  if (task.status === "needs_input" || openOnTask(questions, task.id).length > 0) signals.push("waiting");
  for (const session of taskSessions) signals.push(sessionSignal(session.status));
  const linked = new Set(taskSessions.map((session) => session.agentId).filter((id): id is string => Boolean(id)));
  if (task.agentId) linked.add(task.agentId);
  for (const agent of liveAgents) {
    if (linked.has(agent.id)) signals.push(liveRunSignal(agent));
  }
  if (signals.length === 0 && task.status === "done") return "finished";
  return combineSignals(signals);
}

export function peopleIdsOnTask(task: Task, sessions: AgentSession[]): string[] {
  const ids: string[] = [];
  const add = (id: string | null | undefined) => {
    if (!id || ids.includes(id)) return;
    ids.push(id);
  };
  if (task.assigneeIds.length > 0) for (const id of task.assigneeIds) add(id);
  else add(task.assigneeId);
  for (const session of sessions) {
    if (session.taskId === task.id) add(session.personId);
  }
  return ids;
}

export type AgentLeaf =
  | { kind: "live"; id: string; name: string; agent: LiveCursorAgent }
  | { kind: "session"; id: string; name: string; session: AgentSession };

export function agentLeaves(
  task: Task,
  personId: string,
  sessions: AgentSession[],
  liveAgents: LiveCursorAgent[],
): AgentLeaf[] {
  const mine = sessions.filter((session) => session.taskId === task.id && session.personId === personId);
  const leaves: AgentLeaf[] = [];
  const seen = new Set<string>();
  for (const agent of liveAgents) {
    const linked = task.agentId === agent.id || mine.some((session) => session.agentId === agent.id);
    if (agent.ownerId !== personId || !linked || seen.has(agent.id)) continue;
    seen.add(agent.id);
    leaves.push({ kind: "live", id: agent.id, name: agent.name, agent });
  }
  for (const session of mine) {
    if (session.agentId && seen.has(session.agentId)) continue;
    const name = session.agentId ?? `${session.provider} · ${session.model}`;
    leaves.push({ kind: "session", id: session.id, name, session });
  }
  return leaves;
}

export function leafSignal(leaf: AgentLeaf, taskId: string, sessions: AgentSession[], questions: Question[]): WorkSignal {
  const related =
    leaf.kind === "live"
      ? sessions.filter((session) => session.taskId === taskId && session.agentId === leaf.id)
      : [leaf.session];
  const waiting = openOnTask(questions, taskId).some((question) => {
    if (leaf.kind === "session") {
      return question.sessionId === leaf.session.id || (leaf.session.agentId !== null && question.agentId === leaf.session.agentId);
    }
    return question.agentId === leaf.id || related.some((session) => session.id === question.sessionId);
  });
  const signals = related.map((session) => sessionSignal(session.status));
  if (waiting) signals.push("waiting");
  if (leaf.kind === "live") signals.push(liveRunSignal(leaf.agent));
  return combineSignals(signals);
}

export function personSignal(
  task: Task,
  personId: string,
  sessions: AgentSession[],
  questions: Question[],
  liveAgents: LiveCursorAgent[],
): WorkSignal {
  const leaves = agentLeaves(task, personId, sessions, liveAgents);
  const signals = leaves.map((leaf) => leafSignal(leaf, task.id, sessions, questions));
  if (openOnTask(questions, task.id).some((question) => question.personId === personId)) signals.push("waiting");
  if (signals.length === 0) {
    if (task.status === "done") return "finished";
    if (task.status === "needs_input") return "waiting";
    return "idle";
  }
  return combineSignals(signals);
}

export function runIsBusy(runStatus: string | null): boolean {
  return runStatus === "RUNNING" || runStatus === "CREATING" || runStatus === "WAITING_FOR_BACKGROUND_WORK";
}

export type AgentLogLine = {
  id: string;
  role: string;
  text: string;
};

function logRole(type: string): string {
  if (type === "user" || type === "user_message") return "User";
  if (type === "assistant" || type === "assistant_message") return "Agent";
  if (type === "tool") return "Tool";
  if (type === "system") return "System";
  return type.replaceAll("_", " ");
}

/**
 * The log opened from an agent tile.
 * A Cursor conversation wins, because it is that agent's own transcript.
 * Otherwise the room's turns for the session, then the task events for that agent.
 */
export function agentLogLines(
  conversation: Array<{ id: string; type: string; text: string }>,
  turns: Turn[],
  events: RoomEvent[],
): AgentLogLine[] {
  const fromConversation = conversation.flatMap((message) => {
    const text = message.text.trim();
    if (!text) return [];
    return [{ id: message.id, role: logRole(message.type), text }];
  });
  if (fromConversation.length > 0) return fromConversation;
  const fromTurns = turns.flatMap((turn) => {
    const text = turn.content.trim();
    if (!text) return [];
    const role = turn.toolName ? `${logRole(turn.role)} · ${turn.toolName}` : logRole(turn.role);
    return [{ id: turn.id, role, text }];
  });
  if (fromTurns.length > 0) return fromTurns;
  return events.flatMap((event) => {
    const text = event.body.trim();
    if (!text) return [];
    return [{ id: event.id, role: "Update", text }];
  });
}
