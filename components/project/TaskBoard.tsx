"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { agentName, personName } from "@/lib/domain/lookup";
import { statusLabel, statusOrder } from "@/lib/domain/status";
import type { RoomState, Task, TaskStatus } from "@/lib/domain/types";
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
  canCreate,
  canAssign,
  onCreate,
  onAssign,
}: {
  room: RoomState;
  canAct: boolean;
  canCreate: boolean;
  canAssign: (task: Task) => boolean;
  onCreate: (title: string) => void;
  onAssign: (taskId: string, assigneeId: string, agentId: string | null) => void;
}) {
  const [title, setTitle] = useState("");

  return (
    <section aria-label="Task board" className="min-w-0">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2 className="font-display text-3xl">Tasks</h2>
        {canCreate ? (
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
        ) : (
          <p className="text-sm text-muted">Project managers add tasks. You steer the cards assigned to you.</p>
        )}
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
                    canAct={canAct && canAssign(task)}
                    onAssign={onAssign}
                    tone={columnTone[status]}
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
}: {
  room: RoomState;
  task: Task;
  canAct: boolean;
  onAssign: (taskId: string, assigneeId: string, agentId: string | null) => void;
  tone: string;
}) {
  const [assigneeId, setAssigneeId] = useState(task.assigneeId ?? room.people[0]?.id ?? "");
  const [agentId, setAgentId] = useState(task.agentId ?? "");
  const linked = [...new Set(room.emails.filter((email) => email.taskId === task.id).map((email) => email.subject.replace(/^re:\s*/i, "")))];

  return (
    <article className={cn("min-w-0 rounded-2xl border bg-card p-3", tone)}>
      <h4 className="break-words font-medium leading-6">{task.title}</h4>
      <p className="mt-2 break-words text-sm text-muted">
        {personName(room.people, task.assigneeId)} · {agentName(room.agents, task.agentId)}
      </p>
      {linked.map((subject) => (
        <p key={subject} className="mt-2 break-words text-xs text-copper-deep">
          Email · {subject}
        </p>
      ))}
      {task.status === "done" || !canAct ? null : (
        <form
          className="mt-3 flex min-w-0 flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!assigneeId) return;
            onAssign(task.id, assigneeId, agentId || null);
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
    </article>
  );
}
