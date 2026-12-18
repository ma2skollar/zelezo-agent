"use client";

import { useEffect, useState } from "react";
import { roleLabel } from "@/lib/domain/catalog";
import {
  agentName,
  agentRunStartedAt,
  agentRunStatus,
  currentTask,
  formatDuration,
  personName,
} from "@/lib/domain/lookup";
import { statusLabel } from "@/lib/domain/status";
import type { RoomState, TaskStatus } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

const runTone: Record<TaskStatus | "idle", string> = {
  idle: "text-muted",
  up_next: "text-muted",
  in_progress: "text-sage",
  needs_input: "text-copper-deep",
  done: "text-muted",
};

function runLabel(status: TaskStatus | "idle"): string {
  if (status === "idle") return "Idle";
  if (status === "in_progress") return "Running on Grok Build";
  if (status === "needs_input") return "Needs input";
  if (status === "done") return "Done";
  return statusLabel(status);
}

export function AgentPanel({ room, activity }: { room: RoomState; activity: Record<string, string> }) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <section aria-label="Agents" className="min-w-0">
      <h2 className="font-display text-3xl">Demo agents</h2>
      <p className="mt-1 text-sm text-muted">
        Lindenhof story agents (seeded). For your real Cursor runs, use <span className="font-medium">Live from Cursor</span>.
      </p>
      <div className="mt-3 flex flex-col gap-3">
        {room.agents.map((agent) => {
          const task = currentTask(room.tasks, agent.id);
          const owner = room.people.find((person) => person.id === agent.ownerId);
          const live = activity[agent.id] ?? "Waiting for a task.";
          const status = agentRunStatus(task);
          const startedAt = agentRunStartedAt(room.events, agent.id, task);
          const duration = formatDuration(startedAt, nowMs);
          const current = status === "in_progress" || status === "needs_input";
          return (
            <article key={agent.id} className="min-w-0 rounded-2xl border border-line bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-medium">{agent.name}</h3>
                  <p className="text-sm text-muted">
                    Owner {personName(room.people, agent.ownerId)}
                    {owner ? ` · ${roleLabel(owner.role)}` : null}
                  </p>
                </div>
                <p className={cn("shrink-0 text-xs font-medium", runTone[status])}>{runLabel(status)}</p>
              </div>
              <p className="mt-3 break-words text-sm">
                {current ? "Current task" : "Last task"}: {task ? task.title : "None yet"}
                {task ? <span className="text-muted"> · {statusLabel(task.status)}</span> : null}
              </p>
              {duration ? (
                <p className="mt-1 font-mono text-xs text-muted" aria-live="polite">
                  Run duration {duration}
                </p>
              ) : null}
              <p className="mt-2 break-words text-sm leading-6" aria-live="polite">
                {agentName(room.agents, agent.id)} is doing this now: {live}
              </p>
              {agent.runUrl ? (
                <a
                  href={agent.runUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-block text-xs font-medium text-copper-deep underline-offset-2 hover:underline"
                >
                  Open in Grok Build
                </a>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
