import { providerLabel } from "./providers.ts";
import type { Agent, Person, RoomEvent, RoomState, Task, TaskStatus } from "./types.ts";

export function personName(people: Person[], id: string | null | undefined): string {
  if (!id) return "Unassigned";
  return people.find((person) => person.id === id)?.name ?? "Someone";
}

export function agentName(agents: Agent[], id: string | null | undefined): string {
  if (!id) return "No agent";
  return agents.find((agent) => agent.id === id)?.name ?? "Agent";
}

export function peopleNames(people: Person[], ids: string[]): string {
  if (ids.length === 0) return "Unassigned";
  return ids.map((id) => personName(people, id)).join(", ");
}

export function actorName(state: Pick<RoomState, "people" | "agents">, id: string): string {
  if (id === "client") return "The client";
  if (id.startsWith("model:")) return providerLabel(id.slice("model:".length));
  return (
    state.people.find((person) => person.id === id)?.name ??
    state.agents.find((agent) => agent.id === id)?.name ??
    "Someone"
  );
}

export function currentTask(tasks: Task[], agentId: string): Task | null {
  return (
    tasks.find((task) => task.agentId === agentId && (task.status === "in_progress" || task.status === "needs_input")) ??
    [...tasks].reverse().find((task) => task.agentId === agentId) ??
    null
  );
}

/** When the agent's current run entered in_progress or needs_input (ISO), if still active. */
export function agentRunStartedAt(events: RoomEvent[], agentId: string, task: Task | null): string | null {
  if (!task || (task.status !== "in_progress" && task.status !== "needs_input")) return null;
  let started: string | null = null;
  for (const event of events) {
    if (event.taskId !== task.id) continue;
    if (event.type === "status_changed" && event.status === task.status) {
      started = event.at;
    }
    if (event.type === "task_assigned" && event.agentId === agentId && task.status === "in_progress") {
      started = started ?? event.at;
    }
  }
  return started;
}

export function agentRunStatus(task: Task | null): TaskStatus | "idle" {
  if (!task) return "idle";
  if (task.status === "in_progress" || task.status === "needs_input" || task.status === "done") return task.status;
  return "idle";
}

export function formatDuration(startedAt: string | null, nowMs: number): string | null {
  if (!startedAt) return null;
  const started = Date.parse(startedAt);
  if (Number.isNaN(started)) return null;
  const seconds = Math.max(0, Math.floor((nowMs - started) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${rest}s`;
  return `${rest}s`;
}

export function canCreateTasks(role: Person["role"] | undefined): boolean {
  return role === "admin" || role === "pm";
}

export function canManage(person: Person | undefined): boolean {
  return person?.role === "admin" || person?.role === "pm";
}

/** Board sentinel: create a new Grok Build agent for this task. */
export const NEW_CURSOR_AGENT = "__new__";

export function canAssign(
  actor: Person | undefined,
  assigneeId: string,
  agentId: string | null,
  agents: Array<{ id: string; ownerId: string | null }>,
): boolean {
  if (!actor) return false;
  if (actor.role === "admin" || actor.role === "pm") return true;
  if (actor.role !== "developer") return false;
  if (assigneeId !== actor.id) return false;
  if (!agentId || agentId === NEW_CURSOR_AGENT) return true;
  const agent = agents.find((item) => item.id === agentId);
  return Boolean(agent && agent.ownerId === actor.id);
}

export function liveAgentName(agents: Array<{ id: string; name: string }>, id: string | null | undefined): string {
  if (!id) return "No agent";
  if (id === NEW_CURSOR_AGENT) return "Launching…";
  return agents.find((agent) => agent.id === id)?.name ?? id;
}

export function canAnswerQuestion(actor: Person | undefined, questionPersonId: string): boolean {
  if (!actor) return false;
  if (actor.role === "admin" || actor.role === "pm") return true;
  return actor.id === questionPersonId;
}
