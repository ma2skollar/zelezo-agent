"use client";

import { useEffect, useState } from "react";
import { peopleNames } from "@/lib/domain/lookup";
import type { AgentSession, RoomState, Turn } from "@/lib/domain/types";

type Payload = { sessions: AgentSession[]; turns: Turn[] };

export function TranscriptPanel({ room, seat }: { room: RoomState; seat: string | null }) {
  const [taskId, setTaskId] = useState(room.tasks[0]?.id ?? "");
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!seat || !taskId) return;
    let cancelled = false;
    const load = async () => {
      const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/transcript`, {
        headers: { "x-zelezo-person": seat },
      });
      const body = (await response.json()) as Payload & { error?: string };
      if (cancelled) return;
      if (!response.ok) {
        setPayload(null);
        setError(body.error ?? "The log could not be loaded.");
        return;
      }
      setError(null);
      setPayload({ sessions: body.sessions ?? [], turns: body.turns ?? [] });
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [seat, taskId, room.tasks, room.questions]);

  return (
    <section aria-label="Chat logs" className="min-w-0">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2 className="font-display text-3xl">Logs</h2>
        <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
          Task
          <select
            value={taskId}
            onChange={(event) => setTaskId(event.target.value)}
            className="h-10 min-w-0 rounded-full border border-line bg-card px-4 text-sm text-ink"
          >
            {room.tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!seat ? <p className="text-sm text-muted">Pick a seat to read logs.</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-copper-deep">
          {error}
        </p>
      ) : null}
      {payload ? (
        <div className="flex flex-col gap-4">
          <ul className="flex flex-col gap-2">
            {payload.sessions.length === 0 ? <li className="text-sm text-muted">No agent session on this task yet.</li> : null}
            {payload.sessions.map((session) => (
              <li key={session.id} className="rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                <p className="font-medium">
                  {session.provider} · {session.model}
                </p>
                <p className="text-muted">
                  {session.source} · {session.status} · {peopleNames(room.people, [session.personId])}
                </p>
              </li>
            ))}
          </ul>
          <ol className="flex flex-col gap-2">
            {payload.turns.map((turn) => (
              <li key={turn.id} className="rounded-2xl bg-paper px-4 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-copper-deep">
                  {turn.role}
                  {turn.model ? ` · ${turn.model}` : ""}
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{turn.content}</p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
