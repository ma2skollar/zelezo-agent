"use client";

import { useEffect, useState } from "react";
import { peopleNames } from "@/lib/domain/lookup";
import type { AgentSession, RoomState, Turn } from "@/lib/domain/types";

type Payload = { sessions?: AgentSession[]; turns: Turn[]; nextCursor: string | null };

/** How many query/output lines the Logs section paints. Storage keeps the rest. */
const RECENT_LOGS = 10;

function newestTurnFirst(a: Turn, b: Turn): number {
  const byTime = b.createdAt.localeCompare(a.createdAt);
  return byTime !== 0 ? byTime : b.seq - a.seq;
}

export function TranscriptPanel({
  room,
  seat,
  taskId: fixedTaskId,
  embedded = false,
}: {
  room: RoomState;
  seat: string | null;
  taskId?: string;
  embedded?: boolean;
}) {
  const [pickedTaskId, setPickedTaskId] = useState(room.tasks[0]?.id ?? "");
  const taskId = fixedTaskId ?? pickedTaskId;
  const [personId, setPersonId] = useState(seat ?? "");
  const [mode, setMode] = useState<"task" | "person">("task");
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const viewer = room.people.find((person) => person.id === seat);
  const canBrowsePeople = viewer?.role === "pm" || viewer?.role === "admin";
  const showRecentOnly = !embedded;

  useEffect(() => {
    if (!seat) return;
    const subject = mode === "person" ? personId || seat : taskId;
    if (!subject) return;
    let cancelled = false;
    const load = async () => {
      const params = new URLSearchParams();
      if (showRecentOnly) params.set("limit", String(RECENT_LOGS));
      const query = params.size > 0 ? `?${params.toString()}` : "";
      const path =
        mode === "person"
          ? `/api/people/${encodeURIComponent(subject)}/transcript${query}`
          : `/api/tasks/${encodeURIComponent(subject)}/transcript${query}`;
      const response = await fetch(path, { headers: { "x-zelezo-person": seat } });
      const body = (await response.json()) as Payload & { error?: string };
      if (cancelled) return;
      if (!response.ok) {
        setPayload(null);
        setError(body.error ?? "The log could not be loaded.");
        return;
      }
      setError(null);
      setPayload({ sessions: body.sessions ?? [], turns: body.turns ?? [], nextCursor: body.nextCursor ?? null });
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [seat, taskId, personId, mode, room.tasks, room.questions, showRecentOnly]);

  async function older() {
    if (!seat || !payload?.nextCursor) return;
    const subject = mode === "person" ? personId || seat : taskId;
    const path =
      mode === "person"
        ? `/api/people/${encodeURIComponent(subject)}/transcript?before=${encodeURIComponent(payload.nextCursor)}`
        : `/api/tasks/${encodeURIComponent(subject)}/transcript?before=${encodeURIComponent(payload.nextCursor)}`;
    const response = await fetch(path, { headers: { "x-zelezo-person": seat } });
    const body = (await response.json()) as Payload & { error?: string };
    if (!response.ok) {
      setError(body.error ?? "Older turns could not be loaded.");
      return;
    }
    setPayload({
      sessions: payload.sessions,
      turns: [...(body.turns ?? []), ...payload.turns],
      nextCursor: body.nextCursor ?? null,
    });
  }

  return (
    <section aria-label={embedded ? "Task transcript" : "Chat logs"} className="min-w-0">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className={embedded ? "text-lg font-medium" : "font-display text-3xl"}>{embedded ? "Transcript" : "Logs"}</h2>
          {showRecentOnly ? (
            <p className="mt-1 text-sm text-muted">Ten most recent queries and outputs. Older logs stay saved.</p>
          ) : null}
        </div>
        {embedded ? null : (
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
            <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
              View
              <select
                aria-label="Log view"
                value={mode}
                onChange={(event) => setMode(event.target.value === "person" ? "person" : "task")}
                className="h-10 min-w-0 rounded-full border border-line bg-card px-4 text-sm text-ink"
              >
                <option value="task">By task</option>
                <option value="person">By developer</option>
              </select>
            </label>
            {mode === "task" ? (
              <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
                Task
                <select
                  value={taskId}
                  onChange={(event) => setPickedTaskId(event.target.value)}
                  className="h-10 min-w-0 rounded-full border border-line bg-card px-4 text-sm text-ink"
                >
                  {room.tasks.map((task) => (
                    <option key={task.id} value={task.id}>
                      {task.title}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="flex min-w-0 flex-col gap-1 text-sm text-muted">
                Developer
                <select
                  aria-label="Developer log"
                  value={canBrowsePeople ? personId : seat ?? ""}
                  onChange={(event) => setPersonId(event.target.value)}
                  className="h-10 min-w-0 rounded-full border border-line bg-card px-4 text-sm text-ink"
                >
                  {(canBrowsePeople ? room.people : room.people.filter((person) => person.id === seat)).map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </div>
      {!seat ? <p className="text-sm text-muted">Pick a seat to read logs.</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-copper-deep">
          {error}
        </p>
      ) : null}
      {!showRecentOnly && payload?.nextCursor ? (
        <button type="button" onClick={() => void older()} className="mb-3 text-sm text-copper-deep">
          Load older turns
        </button>
      ) : null}
      {payload ? (
        <div className="flex flex-col gap-4">
          {mode === "task" ? (
            <ul className="flex flex-col gap-2">
              {(payload.sessions ?? []).length === 0 ? <li className="text-sm text-muted">No agent session on this task yet.</li> : null}
              {(payload.sessions ?? []).map((session) => (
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
          ) : null}
          <ol className="flex flex-col gap-2">
            {(showRecentOnly ? [...payload.turns].sort(newestTurnFirst).slice(0, RECENT_LOGS) : payload.turns).map((turn) => (
              <li key={turn.id} className="rounded-2xl bg-paper px-4 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-copper-deep">
                  {turn.role}
                  {turn.toolName ? ` · ${turn.toolName}` : ""}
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
