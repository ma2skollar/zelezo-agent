"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { isLaunchFailure } from "@/lib/domain/dispatch";
import { canAssign, liveAgentName, NEW_CURSOR_AGENT, peopleNames } from "@/lib/domain/lookup";
import { statusLabel, statusOrder } from "@/lib/domain/status";
import type { CredentialView, LiveCursorAgent, Person, Snapshot, Task, TaskStatus } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { QuestionList } from "./QuestionList";
import { TranscriptPanel } from "./TranscriptPanel";

const columnTone: Record<TaskStatus, string> = {
  up_next: "border-line",
  in_progress: "border-copper",
  needs_input: "border-copper-deep",
  done: "border-sage",
};

export function TaskBoard({
  room,
  seat,
  canAct,
  canCreate,
  onCreate,
  onAssign,
  credentials,
  onStart,
  onAnswer,
  canAnswer,
  roomError,
}: {
  room: Snapshot;
  seat: string | null;
  canAct: boolean;
  canCreate: boolean;
  onCreate: (title: string) => void;
  onAssign: (taskId: string, assigneeId: string, agentId: string | null, assigneeIds: string[]) => void;
  credentials: CredentialView[];
  onStart: (taskId: string, credentialId: string, model?: string) => void;
  onAnswer: (questionId: string, text: string) => void;
  canAnswer: (questionPersonId: string) => boolean;
  roomError?: string | null;
}) {
  const [title, setTitle] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const seated = room.people.find((person) => person.id === seat);
  const openTask = room.tasks.find((task) => task.id === openId) ?? null;
  const openSessions = room.sessions.filter((session) => session.taskId === openId);

  return (
    <section aria-label="Task board" className="min-w-0">
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2 className="font-display text-3xl">Tasks</h2>
        <form
          className="flex w-full min-w-0 flex-col gap-2 sm:max-w-md sm:flex-1 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            const next = title.trim();
            if (!next || !canCreate) return;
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
            placeholder={canCreate ? "New task" : "Only the PM can add tasks"}
            disabled={!canCreate}
            onChange={(event) => setTitle(event.target.value)}
            className="h-10 min-h-10 w-full min-w-0 shrink-0 rounded-full border border-line bg-card px-4 text-sm disabled:opacity-60 sm:flex-1"
          />
          <Button type="submit" disabled={!canCreate || title.trim().length === 0}>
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
                    liveAgents={room.liveAgents}
                    task={task}
                    seated={seated}
                    canAct={canAct}
                    onAssign={onAssign}
                    tone={columnTone[status]}
                    credentials={credentials}
                    seat={seat}
                    onStart={onStart}
                    open={openId === task.id}
                    onOpen={() => setOpenId((current) => (current === task.id ? null : task.id))}
                    roomError={roomError}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
      {openTask ? (
        <section aria-label={`${openTask.title} detail`} className="mt-4 rounded-[28px] border border-line bg-card p-4">
          <h3 className="text-lg leading-7">{openTask.title}</h3>
          <p className="mt-2 text-sm text-muted">
            {peopleNames(
              room.people,
              openTask.assigneeIds.length > 0 ? openTask.assigneeIds : openTask.assigneeId ? [openTask.assigneeId] : [],
            )}{" "}
            · {liveAgentName(room.liveAgents, openTask.agentId)}
          </p>
          <ul className="mt-3 flex flex-col gap-2">
            {openSessions.length === 0 ? <li className="text-sm text-muted">No live session on this task.</li> : null}
            {openSessions.map((session) => (
              <li key={session.id} className="text-sm">
                {session.provider} · {session.model} · {session.status}
              </li>
            ))}
          </ul>
          <div className="mt-4">
            <QuestionList
              room={room}
              seat={seat}
              canAct={canAct}
              canAnswer={canAnswer}
              onAnswer={onAnswer}
              taskId={openTask.id}
            />
          </div>
          <div className="mt-4">
            <TranscriptPanel room={room} seat={seat} taskId={openTask.id} embedded />
          </div>
        </section>
      ) : null}
    </section>
  );
}

function TaskCard({
  room,
  liveAgents,
  task,
  seated,
  canAct,
  onAssign,
  tone,
  credentials,
  seat,
  onStart,
  open,
  onOpen,
  roomError,
}: {
  room: Snapshot;
  liveAgents: LiveCursorAgent[];
  task: Task;
  seated: Person | undefined;
  canAct: boolean;
  onAssign: (taskId: string, assigneeId: string, agentId: string | null, assigneeIds: string[]) => void;
  tone: string;
  credentials: CredentialView[];
  seat: string | null;
  onStart: (taskId: string, credentialId: string, model?: string) => void;
  open: boolean;
  onOpen: () => void;
  roomError?: string | null;
}) {
  const defaultAssignee =
    seated?.role === "developer" ? seated.id : (task.assigneeId ?? room.people[0]?.id ?? "");
  const ownedAgents = liveAgents.filter(
    (agent) => !seated || seated.role !== "developer" || agent.ownerId === seated.id,
  );
  const keyReady =
    Boolean(seat && room.cursorSync.connectedPersonIds.includes(seat)) || room.cursorSync.configured;
  const defaultAgent =
    task.agentId && ownedAgents.some((agent) => agent.id === task.agentId)
      ? task.agentId
      : (ownedAgents.find((agent) => agent.ownerId === defaultAssignee)?.id ??
        (keyReady ? NEW_CURSOR_AGENT : ""));
  const [assigneeId, setAssigneeId] = useState(defaultAssignee);
  const [alsoId, setAlsoId] = useState("");
  const [agentId, setAgentId] = useState(defaultAgent);
  const [credentialId, setCredentialId] = useState("");
  const [localNote, setLocalNote] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const mine = credentials.filter((item) => item.ownerPersonId === null || item.ownerPersonId === seat);
  const assignAllowed = canAct && canAssign(seated, assigneeId, agentId || null, liveAgents);
  const launching = agentId === NEW_CURSOR_AGENT;
  const sendingExisting = Boolean(agentId && agentId !== NEW_CURSOR_AGENT);
  const latestDispatch = [...room.events]
    .reverse()
    .find((event) => event.taskId === task.id && event.type === "agent_update");
  const launchFailure = latestDispatch && isLaunchFailure(latestDispatch.body) ? latestDispatch.body : null;
  const assignLabel = pending
    ? launching
      ? "Launching…"
      : sendingExisting
        ? "Sending…"
        : "Assigning…"
    : launching
      ? "Launch in Grok Build"
      : sendingExisting
        ? "Send to Grok Build"
        : "Assign person only";

  useEffect(() => {
    if (!pending) return;
    if (roomError) {
      setPending(false);
      setLocalNote(roomError);
      return;
    }
    if (launching && task.agentId && task.agentId !== NEW_CURSOR_AGENT) {
      setPending(false);
      setLocalNote(`Linked ${liveAgentName(liveAgents, task.agentId)}.`);
    } else if (!launching && !sendingExisting && task.assigneeId === assigneeId) {
      setPending(false);
    } else if (sendingExisting && task.agentId === agentId) {
      setPending(false);
      setLocalNote(`Linked ${liveAgentName(liveAgents, task.agentId)}.`);
    }
  }, [pending, roomError, task.agentId, task.assigneeId, launching, sendingExisting, agentId, assigneeId, liveAgents]);

  return (
    <article className={cn("min-w-0 rounded-2xl border bg-card p-3", tone)}>
      <h4 className="break-words font-medium leading-6">
        <button type="button" onClick={onOpen} aria-expanded={open} className="text-left">
          {task.title}
        </button>
      </h4>
      <p className="mt-2 break-words text-sm text-muted">
        {peopleNames(room.people, task.assigneeIds.length > 0 ? task.assigneeIds : task.assigneeId ? [task.assigneeId] : [])} ·{" "}
        {liveAgentName(liveAgents, task.agentId)}
      </p>
      {room.emails.some((email) => email.taskId === task.id) ? (
        <p className="mt-1 text-xs font-medium text-copper-deep">From email</p>
      ) : null}
      {task.status === "done" ? null : (
        <form
          className="mt-3 flex min-w-0 flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!assigneeId || !assignAllowed) {
              setLocalNote(!canAct ? "Pick a seat and wait until the room is live." : "You cannot assign with this seat.");
              return;
            }
            if ((launching || sendingExisting) && !keyReady) {
              setLocalNote("Connect a Cursor API key in the banner first.");
              return;
            }
            const assigneeIds = [...new Set([assigneeId, alsoId].filter(Boolean))];
            setPending(true);
            onAssign(task.id, assigneeId, agentId || null, assigneeIds);
            setLocalNote(
              launching
                ? "Launching a new Grok Build agent… this can take a few seconds."
                : sendingExisting
                  ? "Sending the task prompt to that Grok Build agent…"
                  : "Assigned the person only — pick “New Grok Build agent” to create one.",
            );
          }}
        >
          <div className="flex min-w-0 flex-col gap-2">
            <label className="sr-only" htmlFor={`person-${task.id}`}>
              Person for {task.title}
            </label>
            <select
              id={`person-${task.id}`}
              value={assigneeId}
              onChange={(event) => {
                const next = event.target.value;
                setAssigneeId(next);
                if (agentId === NEW_CURSOR_AGENT) return;
                const match = liveAgents.find((agent) => agent.ownerId === next);
                if (match) setAgentId(match.id);
              }}
              className="h-8 w-full min-w-0 rounded-full border border-line bg-paper px-3 text-xs"
            >
              {room.people
                .filter((person) => seated?.role !== "developer" || person.id === seated.id)
                .map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
            </select>
            {seated?.role === "admin" || seated?.role === "pm" ? (
              <>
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
              </>
            ) : null}
            <label className="sr-only" htmlFor={`agent-${task.id}`}>
              Cursor agent for {task.title}
            </label>
            <select
              id={`agent-${task.id}`}
              value={agentId}
              onChange={(event) => {
                setAgentId(event.target.value);
                setLocalNote(null);
              }}
              className="h-8 w-full min-w-0 rounded-full border border-line bg-paper px-3 text-xs"
            >
              <option value="">No agent (person only)</option>
              <option value={NEW_CURSOR_AGENT}>New Grok Build agent</option>
              {ownedAgents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name} ({agent.id.slice(0, 12)}…)
                </option>
              ))}
            </select>
            {!keyReady ? (
              <p className="text-xs text-copper-deep">Connect a Cursor API key in the banner before launching or sending to Grok Build.</p>
            ) : null}
            {localNote && localNote !== launchFailure ? (
              <p
                role={isLaunchFailure(localNote) || (roomError != null && localNote === roomError) ? "alert" : "status"}
                className={cn(
                  "text-xs",
                  isLaunchFailure(localNote) || (roomError != null && localNote === roomError) ? "text-copper-deep" : "text-muted",
                )}
              >
                {localNote}
              </p>
            ) : null}
            {launchFailure ? (
              <p role="alert" className="break-words text-xs font-medium text-copper-deep">
                {launchFailure}
              </p>
            ) : latestDispatch ? (
              <p className="break-words text-xs text-muted">Last update: {latestDispatch.body}</p>
            ) : null}
          </div>
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            disabled={!assignAllowed || pending}
            aria-label={`${assignLabel} for ${task.title}`}
          >
            {assignLabel}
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
