"use client";

import { agentName, currentTask, personName } from "@/lib/domain/lookup";
import { statusLabel } from "@/lib/domain/status";
import type { RoomState } from "@/lib/domain/types";

export function AgentPanel({ room, activity }: { room: RoomState; activity: Record<string, string> }) {
  return (
    <section aria-label="Agents" className="min-w-0">
      <h2 className="font-display text-3xl">Agents</h2>
      <div className="mt-3 flex flex-col gap-3">
        {room.agents.map((agent) => {
          const task = currentTask(room.tasks, agent.id);
          const owner = personName(room.people, agent.ownerId);
          const live = activity[agent.id] ?? "Waiting for a task.";
          const current = task && (task.status === "in_progress" || task.status === "needs_input");
          return (
            <article key={agent.id} className="min-w-0 rounded-2xl border border-line bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-medium">{agent.name}</h3>
                  <p className="text-sm text-muted">Owner {owner}</p>
                </div>
                <p className="shrink-0 text-xs text-sage">Running</p>
              </div>
              <p className="mt-3 break-words text-sm">
                {current ? "Current task" : "Last task"}: {task ? task.title : "None yet"}
                {task ? <span className="text-muted"> · {statusLabel(task.status)}</span> : null}
              </p>
              <p className="mt-2 break-words text-sm leading-6" aria-live="polite">
                {agentName(room.agents, agent.id)} is doing this now: {live}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
