import { providerLabel } from "./providers.ts";
import type { Agent, Person, RoomState, Task } from "./types.ts";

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
