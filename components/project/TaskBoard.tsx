"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { agentName, peopleNames } from "@/lib/domain/lookup";
import { statusLabel, statusOrder } from "@/lib/domain/status";
import type { CredentialView, RoomState, Task, TaskStatus } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

const columnTone: Record<TaskStatus, string> = {
  up_next: "border-line",
  in_progress: "border-copper",
  needs_input: "border-copper-deep",
  done: "border-sage",
};

export function TaskBoard({
  room,
  canAct,
  onCreate,
  onAssign,
  credentials,
  seat,
  onStart,
}: {
  room: RoomState;
  canAct: boolean;
  onCreate: (title: string) => void;
  onAssign: (taskId: string, assigneeId: string, agentId: string | null, assigneeIds: string[]) => void;
  credentials: CredentialView[];
  seat: string | null;
  onStart: (taskId: string, credentialId: string, model?: string) => void;
}) {
  const [title, setTitle] = useState("");

  return (
    <section aria-label="Task board" className="min-w-0">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2 className="font-display text-3xl">Tasks</h2>
        <form
          className="flex w-full min-w-0 flex-col gap-2 sm:max-w-md sm:flex-1 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            const next = title.trim();
            if (!next) return;
            onCreate(next);
            setTitle("");
          }}
        >
          <label className="sr-only" htmlFor="new-task">
            New task
          </label>
          <input
            id="new-task"
            value={title}
            maxLength={120}
            placeholder="New task"
            onChange={(event) => setTitle(event.target.value)}
            className="h-10 min-h-10 w-full min-w-0 shrink-0 rounded-full border border-line bg-card px-4 text-sm sm:flex-1"
          />
          <Button type="submit" disabled={!canAct || title.trim().length === 0}>
            Add task
          </Button>
        </form>
      </div>
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        {statusOrder.map((status) => {
          const tasks = room.tasks.filter((task) => task.status === status);
          return (
            <section key={status} aria-label={statusLabel(status)} className="min-w-0 rounded-2xl bg-paper p-3">
              <h3 className="flex items-baseline justify-between gap-2 text-sm font-medium">
                {statusLabel(status)}
                <span className="font-mono text-xs text-muted">{tasks.length}</span>
              </h3>
              <div className="mt-3 flex flex-col gap-2">
                {tasks.length === 0 ? <p className="text-sm text-muted">Nothing here.</p> : null}
                {tasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    room={room}
                    task={task}
                    canAct={canAct}
                    onAssign={onAssign}
                    tone={columnTone[status]}
                    credentials={credentials}
                    seat={seat}
                    onStart={onStart}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}

function TaskCard({
  room,
  task,
  canAct,
  onAssign,
  tone,
  credentials,
  seat,
  onStart,
}: {
  room: RoomState;
  task: Task;
  canAct: boolean;
  onAssign: (taskId: string, assigneeId: string, agentId: string | null, assigneeIds: string[]) => void;
  tone: string;
  credentials: CredentialView[];
  seat: string | null;
  onStart: (taskId: string, credentialId: string, model?: string) => void;
}) {
  const [assigneeId, setAssigneeId] = useState(task.assigneeId ?? room.people[0]?.id ?? "");
  const [alsoId, setAlsoId] = useState("");
  const [agentId, setAgentId] = useState(task.agentId ?? "");
  const [credentialId, setCredentialId] = useState("");
  const mine = credentials.filter((item) => item.ownerPersonId === null || item.ownerPersonId === seat);

  return (
    <article className={cn("min-w-0 rounded-2xl border bg-card p-3", tone)}>
      <h4 className="break-words font-medium leading-6">{task.title}</h4>
      <p className="mt-2 break-words text-sm text-muted">
        {peopleNames(room.people, task.assigneeIds.length > 0 ? task.assigneeIds : task.assigneeId ? [task.assigneeId] : [])} ·{" "}
        {agentName(room.agents, task.agentId)}
      </p>
      {task.status === "done" ? null : (
        <form
          className="mt-3 flex min-w-0 flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!assigneeId) return;
            const assigneeIds = [...new Set([assigneeId, alsoId].filter(Boolean))];
            onAssign(task.id, assigneeId, agentId || null, assigneeIds);
          }}
        >
          <div className="flex min-w-0 flex-col gap-2">
            <label className="sr-only" htmlFor={`person-${task.id}`}>
              Person for {task.title}
            </label>
            <select
              id={`person-${task.id}`}
              value={assigneeId}
              onChange={(event) => setAssigneeId(event.target.value)}
              className="h-8 w-full min-w-0 rounded-full border border-line bg-paper px-3 text-xs"
            >
              {room.people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor={`also-${task.id}`}>
              Also assign {task.title}
            </label>
            <select
              id={`also-${task.id}`}
              value={alsoId}
              onChange={(event) => setAlsoId(event.target.value)}
              className="h-8 w-full min-w-0 rounded-full border border-line bg-paper px-3 text-xs"
            >
              <option value="">No second developer</option>
              {room.people
                .filter((person) => person.id !== assigneeId)
                .map((person) => (
                  <option key={person.id} value={person.id}>
                    Also {person.name}
                  </option>
                ))}
            </select>
            <label className="sr-only" htmlFor={`agent-${task.id}`}>
              Agent for {task.title}
            </label>
            <select
              id={`agent-${task.id}`}
              value={agentId}
              onChange={(event) => setAgentId(event.target.value)}
              className="h-8 w-full min-w-0 rounded-full border border-line bg-paper px-3 text-xs"
            >
              <option value="">No agent</option>
              {room.agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="secondary" size="sm" disabled={!canAct} aria-label={`Assign ${task.title}`}>
            Assign
          </Button>
        </form>
      )}
      {task.status === "done" || mine.length === 0 ? null : (
        <form
          className="mt-3 flex min-w-0 flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!credentialId) return;
            const credential = mine.find((item) => item.id === credentialId);
            onStart(task.id, credentialId, credential?.defaultModel);
          }}
        >
          <label className="sr-only" htmlFor={`key-${task.id}`}>
            Model key for {task.title}
          </label>
          <select
            id={`key-${task.id}`}
            value={credentialId}
            onChange={(event) => setCredentialId(event.target.value)}
            className="h-8 w-full min-w-0 rounded-full border border-line bg-paper px-3 text-xs"
          >
            <option value="">Run with a saved key</option>
            {mine.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label} · {item.defaultModel}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" disabled={!canAct || !credentialId} aria-label={`Run ${task.title}`}>
            Run model
          </Button>
        </form>
      )}
    </article>
  );
}
