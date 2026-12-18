import { actorName, liveAgentName, personName } from "./lookup.ts";
import { statusLabel } from "./status.ts";
import type { RoomEvent, RoomState, Snapshot } from "./types.ts";

function namedAgents(state: RoomState | Snapshot): Array<{ id: string; name: string }> {
  if ("liveAgents" in state && Array.isArray(state.liveAgents) && state.liveAgents.length > 0) {
    return state.liveAgents;
  }
  return state.agents;
}

export function describeEvent(event: RoomEvent, state: RoomState | Snapshot): string {
  const actor = actorName(state, event.actorId);
  const task = state.tasks.find((item) => item.id === event.taskId);
  const title = task ? `“${task.title}”` : event.taskId ? "a task" : "";

  switch (event.type) {
    case "client_request":
      return `${actor} sent the request.`;
    case "task_created":
      return `${actor} added “${event.body}”.`;
    case "task_assigned": {
      const who = personName(state.people, event.personId);
      const withAgent = event.agentId ? ` with ${liveAgentName(namedAgents(state), event.agentId)}` : "";
      return `${actor} assigned ${title || "a task"} to ${who}${withAgent}.`;
    }
    case "status_changed":
      return `${actor} moved ${title || "a task"} to ${statusLabel(event.status ?? "up_next")}.`;
    case "agent_update":
      return `${actor}: ${event.body}`;
    case "question":
      return `${actor} asked ${personName(state.people, event.personId)}.`;
    case "answer":
      return `${actor} answered: ${event.body}`;
    case "session_started":
      return `${actor} started a session on ${title || "a task"}.`;
    case "session_ended":
      return `${actor} finished a session on ${title || "a task"}.`;
    case "credential_set":
      return `${actor} saved a model key. ${event.body}`;
    case "email_linked":
      return `${actor} linked mail “${event.body}” to ${title || "a task"}.`;
    case "email_triaged":
      return `${actor} labeled mail “${event.body}” as ${event.triage ?? "triage"}.`;
    default: {
      const unreachable: never = event.type;
      return unreachable;
    }
  }
}
