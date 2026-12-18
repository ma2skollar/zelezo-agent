import type { Agent, Person, RoomState, Task } from "./types.ts";

export function personName(people: Person[], id: string | null | undefined): string {
  if (!id) return "Unassigned";
  return people.find((person) => person.id === id)?.name ?? "Someone";
}

export function agentName(agents: Agent[], id: string | null | undefined): string {
  if (!id) return "No agent";
  return agents.find((agent) => agent.id === id)?.name ?? "Agent";
}

export function actorName(state: Pick<RoomState, "people" | "agents">, id: string): string {
  if (id === "client") return "The client";
  return (
    state.people.find((person) => person.id === id)?.name ??
    state.agents.find((agent) => agent.id === id)?.name ??
    "Someone"
  );
}

export function currentTask(tasks: Task[], agentId: string): Task | null {
  const owned = tasks.filter((task) => task.agentId === agentId);
  return (
    owned.find((task) => task.status === "in_progress" || task.status === "needs_input") ??
    owned.find((task) => task.status === "done") ??
    owned.at(-1) ??
    null
  );
}
