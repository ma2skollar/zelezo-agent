"use client";

import { useEffect, useState } from "react";
import { formatDuration, formatTokens } from "@/lib/domain/format";
import { currentTask, personName } from "@/lib/domain/lookup";
import { statusLabel } from "@/lib/domain/status";
import type { RoomState, Task } from "@/lib/domain/types";

function runLabel(task: Task | null): string {
  if (!task || task.status === "up_next") return "Idle";
  if (task.status === "in_progress") return "Running";
  if (task.status === "needs_input") return "Needs input";
  return "Done";
}

function RunDuration({ startedAt, pausedAt, live }: { startedAt: string | null; pausedAt: string | null; live: boolean }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);

  if (!startedAt) return <>Not started</>;
  const end = live ? now : new Date(pausedAt ?? startedAt).getTime();
  return <>{formatDuration(end - new Date(startedAt).getTime())}</>;
}

export function AgentPanel({ room, activity }: { room: RoomState; activity: Record<string, string> }) {
  return (
    <section aria-label="Grok Build agents" className="min-w-0">
      <h2 className="font-display text-3xl">Grok Build</h2>
      <p className="mt-1 text-sm text-muted">Each developer’s agent is a Grok Build run. Zelezo shows the run; the work stays in Grok Build.</p>
      <div className="mt-3 flex flex-col gap-3">
        {room.agents.map((agent) => {
          const task = currentTask(room.tasks, agent.id);
          const owner = personName(room.people, agent.ownerId);
          const live = activity[agent.id] ?? "Waiting for a task.";
          const running = task?.status === "in_progress";
          const label = runLabel(task);
          return (
            <article key={agent.id} className="min-w-0 rounded-2xl border border-line bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-medium">Grok Build</h3>
                  <p className="text-sm text-muted">Owner {owner}</p>
                </div>
                <p className="shrink-0 text-xs text-sage">{label}</p>
              </div>
              <p className="mt-3 break-words text-sm">
                {running || task?.status === "needs_input" ? "Current task" : "Last task"}: {task ? task.title : "None yet"}
                {task ? <span className="text-muted"> · {statusLabel(task.status)}</span> : null}
              </p>
              <p className="mt-2 text-sm">
                Run <span className="font-mono text-xs">{agent.runId}</span>
                {" · "}
                <RunDuration startedAt={agent.runStartedAt} pausedAt={agent.runPausedAt} live={Boolean(running)} />
                {" · "}
                {formatTokens(agent.tokens)} tokens
              </p>
              <p className="mt-2 break-words text-sm leading-6" aria-live="polite">
                {live}
              </p>
              <a href={agent.runUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-copper-deep">
                Open in Grok Build
              </a>
            </article>
          );
        })}
      </div>
    </section>
  );
}
