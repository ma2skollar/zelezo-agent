"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/domain/catalog";
import { isLaunchFailure } from "@/lib/domain/dispatch";
import { NEW_CURSOR_AGENT, peopleNames } from "@/lib/domain/lookup";
import { statusLabel } from "@/lib/domain/status";
import type { CredentialView, RoomEvent, Snapshot, Task, TaskStatus, Turn } from "@/lib/domain/types";
import { agentLeaves, agentLogLines, leafSignal, peopleIdsOnTask, personSignal, taskSignal, type AgentLogLine, type WorkSignal } from "@/lib/domain/work";
import { cn } from "@/lib/utils";
import { QuestionList } from "./QuestionList";
import { StatusMark } from "./StatusMark";

const field = "h-10 min-w-0 rounded-full border border-line bg-paper px-4 text-sm text-foreground";

function boardLabel(status: TaskStatus): string {
  if (status === "done") return "Finished";
  return statusLabel(status);
}

type Depth =
  | { level: "tasks" }
  | { level: "people"; taskId: string }
  | { level: "agents"; taskId: string; personId: string }
  | { level: "log"; taskId: string; personId: string; leafId: string };

function eventText(events: RoomEvent[], taskId: string, personId?: string): string {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event || event.taskId !== taskId || !event.body.trim()) continue;
    if (personId && event.personId !== personId && event.actorId !== personId && !event.assigneeIds?.includes(personId)) {
      continue;
    }
    return event.body;
  }
  if (personId) return eventText(events, taskId);
  return "";
}

function newestText(turns: Turn[] | undefined): string {
  if (!turns || turns.length === 0) return "";
  return [...turns].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.seq - b.seq).at(-1)?.content.trim() ?? "";
}

function useTaskTurns(seat: string | null, taskIds: string[], version: string) {
  const [turns, setTurns] = useState<Record<string, Turn[]>>({});
  const ids = taskIds.slice().sort().join("\n");

  useEffect(() => {
    if (!seat || !ids) return;
    let cancelled = false;
    void Promise.all(
      ids.split("\n").map(async (taskId) => {
        const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/transcript?limit=6`, {
          headers: { "x-zelezo-person": seat },
        });
        if (!response.ok) return [taskId, []] as const;
        const body = (await response.json()) as { turns?: Turn[] };
        return [taskId, body.turns ?? []] as const;
      }),
    ).then((rows) => {
      if (!cancelled) setTurns(Object.fromEntries(rows));
    });
    return () => {
      cancelled = true;
    };
  }, [seat, ids, version]);

  return turns;
}

function frame(signal: WorkSignal): string {
  if (signal === "working") return "border-sage/40";
  if (signal === "waiting" || signal === "error") return "border-copper/70";
  return "border-line";
}

function TileShell({
  signal,
  backdrop,
  label,
  onOpen,
  tall = false,
  children,
}: {
  signal: WorkSignal;
  backdrop: string;
  label: string;
  onOpen?: () => void;
  tall?: boolean;
  children: ReactNode;
}) {
  const className = cn(
    "relative flex w-full flex-col overflow-hidden rounded-3xl border bg-card text-left transition-colors",
    tall ? "min-h-56" : "h-56",
    frame(signal),
    onOpen && "hover:border-foreground/30",
  );
  const inner = (
    <>
        <p aria-hidden className="pointer-events-none absolute inset-x-0 top-0 line-clamp-6 p-4 pr-16 font-mono text-[12px] leading-5 text-muted">
        {backdrop || "No model log yet"}
      </p>
      <span className="absolute right-3 top-3">
        <StatusMark signal={signal} />
      </span>
      <span className="relative mt-auto bg-gradient-to-t from-card from-45% via-card/95 to-transparent px-4 pb-4 pt-14">{children}</span>
    </>
  );
  if (onOpen) {
    return (
      <button type="button" onClick={onOpen} aria-label={label} className={className}>
        {inner}
      </button>
    );
  }
  return (
    <article aria-label={label} className={className}>
      {inner}
    </article>
  );
}

export function TaskCanvas({
  room,
  seat,
  section,
  canAct,
  credentials,
  onCreate,
  onAssign,
  onStart,
  roomError,
  onAnswer,
  onInstruct,
  canAnswer,
}: {
  room: Snapshot;
  seat: string | null;
  section: TaskStatus;
  canAct: boolean;
  credentials: CredentialView[];
  onCreate: (title: string) => void;
  onAssign: (taskId: string, assigneeId: string, agentId: string | null, assigneeIds: string[]) => void;
  roomError?: string | null;
  onStart: (taskId: string, credentialId: string, model?: string) => void;
  onAnswer: (questionId: string, text: string) => void;
  onInstruct: (agentId: string, taskId: string, text: string) => void;
  canAnswer: (questionPersonId: string) => boolean;
}) {
  const [picked, setDepth] = useState<Depth>({ level: "tasks" });
  const [title, setTitle] = useState("");
  const tasks = room.tasks.filter((task) => task.status === section);
  const viewer = room.people.find((person) => person.id === seat);
  const logIds = tasks
    .filter((task) => {
      if (!viewer) return false;
      if (viewer.role === "pm" || viewer.role === "admin") return true;
      return task.assigneeId === seat || task.assigneeIds.includes(seat ?? "");
    })
    .map((task) => task.id);
  const version = `${room.events.at(-1)?.id ?? ""}:${room.sessions.map((session) => session.lastActivityAt).join(",")}`;
  const turns = useTaskTurns(seat, logIds, version);

  const pickedTask = picked.level === "tasks" ? null : (room.tasks.find((task) => task.id === picked.taskId) ?? null);
  const pickedPerson =
    picked.level === "agents" || picked.level === "log"
      ? (room.people.find((person) => person.id === picked.personId) ?? null)
      : null;
  const depth: Depth =
    picked.level !== "tasks" && !pickedTask
      ? { level: "tasks" }
      : (picked.level === "agents" || picked.level === "log") && !pickedPerson
        ? { level: "people", taskId: picked.taskId }
        : picked;
  const openTask = depth.level === "tasks" ? null : pickedTask;
  const openPerson = depth.level === "agents" || depth.level === "log" ? pickedPerson : null;
  const logLeaf =
    depth.level === "log" && openTask
      ? (agentLeaves(openTask, depth.personId, room.sessions, room.liveAgents).find((leaf) => leaf.id === depth.leafId) ?? null)
      : null;
  const view: Depth = depth.level === "log" && !logLeaf ? { level: "agents", taskId: depth.taskId, personId: depth.personId } : depth;

  const heading =
    view.level === "log" && logLeaf
      ? logLeaf.name
      : view.level === "agents" && openPerson
        ? openPerson.name
        : view.level === "people" && openTask
          ? openTask.title
          : boardLabel(section);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <nav aria-label="Board depth" className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <button type="button" className="hover:text-foreground" onClick={() => setDepth({ level: "tasks" })}>
              {boardLabel(section)}
            </button>
            {openTask ? (
              <>
                <span aria-hidden>/</span>
                <button
                  type="button"
                  className="max-w-64 truncate hover:text-foreground"
                  onClick={() => setDepth({ level: "people", taskId: openTask.id })}
                >
                  {openTask.title}
                </button>
              </>
            ) : null}
            {openPerson ? (
              <>
                <span aria-hidden>/</span>
                {view.level === "log" && openTask ? (
                  <button
                    type="button"
                    className="hover:text-foreground"
                    onClick={() => setDepth({ level: "agents", taskId: openTask.id, personId: openPerson.id })}
                  >
                    {openPerson.name}
                  </button>
                ) : (
                  <span className="text-foreground">{openPerson.name}</span>
                )}
              </>
            ) : null}
            {view.level === "log" && logLeaf ? (
              <>
                <span aria-hidden>/</span>
                <span className="max-w-64 truncate text-foreground">{logLeaf.name}</span>
              </>
            ) : null}
          </nav>
          <h2 className="mt-1 truncate text-2xl font-medium tracking-tight">{heading}</h2>
          {view.level === "tasks" ? (
            <p className="mt-1 max-w-xl text-sm leading-6 text-muted">
              Three dots means an agent is working. An exclamation mark means it is waiting on someone. A check means the run finished.
            </p>
          ) : null}
        </div>
        {view.level === "tasks" ? (
          <form
            className="flex w-full min-w-0 gap-2 sm:max-w-md"
            onSubmit={(event) => {
              event.preventDefault();
              const next = title.trim();
              if (!next || !canAct) return;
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
              disabled={!canAct}
              onChange={(event) => setTitle(event.target.value)}
              className={cn(field, "min-w-0 flex-1")}
            />
            <Button type="submit" disabled={!canAct || title.trim().length === 0}>
              Add
            </Button>
          </form>
        ) : null}
      </div>

      {view.level === "tasks" ? (
        <>
          <QuestionList
            room={{ ...room, questions: room.questions.filter((question) => tasks.some((task) => task.id === question.taskId)) }}
            seat={seat}
            canAct={canAct}
            canAnswer={canAnswer}
            onAnswer={onAnswer}
            pendingOnly
          />
          {tasks.length === 0 ? <p className="text-sm text-muted">Nothing here.</p> : null}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {tasks.map((task) => {
              const signal = taskSignal(task, room.sessions, room.questions, room.liveAgents);
              const ids = peopleIdsOnTask(task, room.sessions);
              return (
                <TileShell
                  key={task.id}
                  signal={signal}
                  backdrop={newestText(turns[task.id]) || eventText(room.events, task.id)}
                  label={`${task.title}, ${signal}`}
                  onOpen={() => setDepth({ level: "people", taskId: task.id })}
                >
                  <h3 className="text-lg font-medium leading-6">{task.title}</h3>
                  <p className="mt-1 text-sm text-muted">{peopleNames(room.people, ids)}</p>
                </TileShell>
              );
            })}
          </div>
        </>
      ) : null}

      {view.level === "people" && openTask ? (
        <PeopleLevel
          room={room}
          task={openTask}
          turns={turns[openTask.id] ?? []}
          canAct={canAct}
          onAssign={onAssign}
          roomError={roomError}
          onOpen={(personId) => setDepth({ level: "agents", taskId: openTask.id, personId })}
        />
      ) : null}

      {view.level === "agents" && openTask && openPerson ? (
        <AgentLevel
          room={room}
          task={openTask}
          personId={openPerson.id}
          turns={turns[openTask.id] ?? []}
          seat={seat}
          canAct={canAct}
          credentials={credentials}
          canAnswer={canAnswer}
          onAnswer={onAnswer}
          onStart={onStart}
          onOpen={(leafId) => setDepth({ level: "log", taskId: openTask.id, personId: openPerson.id, leafId })}
        />
      ) : null}

      {view.level === "log" && openTask && openPerson && logLeaf ? (
        <AgentLog
          room={room}
          task={openTask}
          leaf={logLeaf}
          seat={seat}
          canAct={canAct}
          version={version}
          onInstruct={onInstruct}
        />
      ) : null}
    </div>
  );
}

function PeopleLevel({
  room,
  task,
  turns,
  canAct,
  onAssign,
  onOpen,
  roomError,
}: {
  room: Snapshot;
  task: Task;
  turns: Turn[];
  canAct: boolean;
  onAssign: (taskId: string, assigneeId: string, agentId: string | null, assigneeIds: string[]) => void;
  onOpen: (personId: string) => void;
  roomError?: string | null;
}) {
  const ids = peopleIdsOnTask(task, room.sessions);
  const people = ids.flatMap((id) => {
    const person = room.people.find((item) => item.id === id);
    return person ? [person] : [];
  });

  return (
    <div className="flex flex-col gap-6">
          <AssignRow room={room} task={task} canAct={canAct} onAssign={onAssign} roomError={roomError} />
      {people.length === 0 ? <p className="text-sm text-muted">Nobody is assigned yet.</p> : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {people.map((person) => {
          const signal = personSignal(task, person.id, room.sessions, room.questions, room.liveAgents);
          const ownTurns = turns.filter((turn) => turn.personId === person.id);
          return (
            <TileShell
              key={person.id}
              signal={signal}
              backdrop={newestText(ownTurns.length > 0 ? ownTurns : turns) || eventText(room.events, task.id, person.id)}
              label={`${person.name}, ${signal}`}
              onOpen={() => onOpen(person.id)}
            >
              <p className="text-xs text-muted">{roleLabel(person.role)}</p>
              <h3 className="text-lg font-medium">{person.name}</h3>
            </TileShell>
          );
        })}
      </div>
    </div>
  );
}

function AssignRow({
  room,
  task,
  canAct,
  onAssign,
  roomError,
}: {
  room: Snapshot;
  task: Task;
  canAct: boolean;
  onAssign: (taskId: string, assigneeId: string, agentId: string | null, assigneeIds: string[]) => void;
  roomError?: string | null;
}) {
  const [assigneeId, setAssigneeId] = useState(task.assigneeId ?? room.people[0]?.id ?? "");
  const [alsoId, setAlsoId] = useState("");
  const [agentId, setAgentId] = useState(task.agentId ?? "");
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const keyReady = room.cursorSync.configured;
  const launching = agentId === NEW_CURSOR_AGENT;
  const sending = Boolean(agentId && agentId !== NEW_CURSOR_AGENT);
  const failure = [...room.events].reverse().find((event) => event.taskId === task.id && event.type === "agent_update" && isLaunchFailure(event.body));
  const label = pending ? (launching ? "Launching…" : sending ? "Sending…" : "Assigning…") : launching ? "Launch" : sending ? "Send" : "Assign";

  useEffect(() => {
    if (!pending) return;
    if (roomError) {
      setPending(false);
      setNote(roomError);
      return;
    }
    if (launching && task.agentId && task.agentId !== NEW_CURSOR_AGENT) setPending(false);
    else if (sending && task.agentId === agentId) setPending(false);
    else if (!launching && !sending && task.assigneeId === assigneeId) setPending(false);
  }, [pending, roomError, task.agentId, task.assigneeId, launching, sending, agentId, assigneeId]);

  return (
    <form
      className="flex flex-col gap-2 rounded-3xl border border-line bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canAct || !assigneeId) {
          setNote("Pick a seat and wait until the room is live.");
          return;
        }
        if ((launching || sending) && !keyReady) {
          setNote("Connect a Cursor API key before launching or sending to Grok Build.");
          return;
        }
        const assigneeIds = [...new Set([assigneeId, alsoId].filter(Boolean))];
        setPending(true);
        setNote(launching ? "Launching a new Grok Build agent…" : sending ? "Sending the task to Grok Build…" : null);
        onAssign(task.id, assigneeId, agentId || null, assigneeIds);
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(11rem,1fr)_minmax(0,1.3fr)_auto] sm:items-center">
      <label className="sr-only" htmlFor={`person-${task.id}`}>
        Developer
      </label>
      <select id={`person-${task.id}`} value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} className={cn(field, "w-full")}>
        {room.people.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor={`also-${task.id}`}>
        Also assign
      </label>
      <select id={`also-${task.id}`} value={alsoId} onChange={(event) => setAlsoId(event.target.value)} className={cn(field, "w-full")}>
        <option value="">Also assign</option>
        {room.people
          .filter((person) => person.id !== assigneeId)
          .map((person) => (
            <option key={person.id} value={person.id}>
              Also {person.name}
            </option>
          ))}
      </select>
      <label className="sr-only" htmlFor={`agent-${task.id}`}>
        Agent
      </label>
      <select id={`agent-${task.id}`} value={agentId} onChange={(event) => { setAgentId(event.target.value); setNote(null); }} className={cn(field, "w-full")}>
        <option value="">No agent</option>
        <option value={NEW_CURSOR_AGENT}>New Grok Build agent</option>
        {room.liveAgents.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.name}
          </option>
        ))}
      </select>
      <Button type="submit" variant="secondary" disabled={!canAct || !assigneeId || pending}>
        {label}
      </Button>
      </div>
      {note && note !== failure?.body ? (
        <p role={isLaunchFailure(note) || note === roomError ? "alert" : "status"} className={cn("text-sm", isLaunchFailure(note) || note === roomError ? "text-copper" : "text-muted")}>
          {note}
        </p>
      ) : null}
      {failure ? (
        <p role="alert" className="text-sm text-copper">
          {failure.body}
        </p>
      ) : null}
    </form>
  );
}

function AgentLevel({
  room,
  task,
  personId,
  turns,
  seat,
  canAct,
  credentials,
  canAnswer,
  onAnswer,
  onStart,
  onOpen,
}: {
  room: Snapshot;
  task: Task;
  personId: string;
  turns: Turn[];
  seat: string | null;
  canAct: boolean;
  credentials: CredentialView[];
  canAnswer: (questionPersonId: string) => boolean;
  onAnswer: (questionId: string, text: string) => void;
  onStart: (taskId: string, credentialId: string, model?: string) => void;
  onOpen: (leafId: string) => void;
}) {
  const person = room.people.find((item) => item.id === personId);
  const leaves = agentLeaves(task, personId, room.sessions, room.liveAgents);
  const mine = credentials.filter((item) => item.ownerPersonId === null || item.ownerPersonId === seat);
  const [credentialId, setCredentialId] = useState("");
  const relatedQuestions = room.questions.filter((question) => {
    if (question.taskId !== task.id) return false;
    if (question.personId === personId) return true;
    return leaves.some((leaf) => leaf.id === question.agentId || (leaf.kind === "session" && leaf.session.id === question.sessionId));
  });

  return (
    <div className="flex flex-col gap-4">
      <QuestionList
        room={{ ...room, questions: relatedQuestions }}
        seat={seat}
        canAct={canAct}
        canAnswer={canAnswer}
        onAnswer={onAnswer}
        taskId={task.id}
      />
      {task.status === "done" || mine.length === 0 ? null : (
        <form
          className="flex flex-col gap-2 rounded-3xl border border-line bg-card p-4 sm:flex-row sm:items-center"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (!credentialId) return;
            const credential = mine.find((item) => item.id === credentialId);
            onStart(task.id, credentialId, credential?.defaultModel);
          }}
        >
          <label className="sr-only" htmlFor={`key-${task.id}`}>
            Model key
          </label>
          <select id={`key-${task.id}`} value={credentialId} onChange={(event) => setCredentialId(event.target.value)} className={cn(field, "sm:min-w-0 sm:flex-1")}>
            <option value="">Run with a saved key</option>
            {mine.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label} · {item.defaultModel}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={!canAct || !credentialId}>
            Run model
          </Button>
        </form>
      )}
      {leaves.length === 0 ? (
        <p className="text-sm text-muted">No agent is running for {person?.name ?? "this developer"} on this task.</p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        {leaves.map((leaf) => {
          const signal = leafSignal(leaf, task.id, room.sessions, room.questions);
          const ownTurns =
            leaf.kind === "session" ? turns.filter((turn) => turn.sessionId === leaf.session.id) : turns.filter((turn) => turn.personId === personId);
          const backdrop = newestText(ownTurns.length > 0 ? ownTurns : turns) || eventText(room.events, task.id, personId);
          const detail =
            leaf.kind === "session" ? `${leaf.session.source} · ${leaf.session.status}` : (leaf.agent.runStatus ?? leaf.agent.status);
          return (
            <TileShell key={leaf.id} signal={signal} backdrop={backdrop} label={`${leaf.name}, ${signal}`} onOpen={() => onOpen(leaf.id)}>
              <h3 className="text-lg font-medium">{leaf.name}</h3>
              <p className="mt-1 text-sm text-muted">{detail}</p>
            </TileShell>
          );
        })}
      </div>
    </div>
  );
}

function useAgentLog(seat: string | null, leaf: ReturnType<typeof agentLeaves>[number], taskId: string, version: string) {
  const key = leaf.kind === "live" ? `live:${leaf.id}` : `session:${leaf.id}`;
  const [remote, setRemote] = useState<{ conversation: Array<{ id: string; type: string; text: string }>; turns: Turn[] }>({
    conversation: [],
    turns: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState("");

  useEffect(() => {
    if (!seat) return;
    let cancelled = false;
    const headers = { "x-zelezo-person": seat };
    const load = async () => {
      if (leaf.kind === "session") {
        const response = await fetch(`/api/sessions/${encodeURIComponent(leaf.session.id)}`, { headers });
        const body = (await response.json()) as { turns?: Turn[]; error?: string };
        if (cancelled) return;
        if (!response.ok) {
          setError(body.error ?? "The log could not be loaded.");
          setRemote({ conversation: [], turns: [] });
        } else {
          setError(null);
          setRemote({ conversation: [], turns: body.turns ?? [] });
        }
        setLoadedKey(`${seat}:${key}`);
        return;
      }
      const [conversationResponse, transcriptResponse] = await Promise.all([
        fetch(`/api/agents/${encodeURIComponent(leaf.agent.id)}/conversation`, { headers }),
        fetch(`/api/tasks/${encodeURIComponent(taskId)}/transcript?limit=200`, { headers }),
      ]);
      const conversationBody = (await conversationResponse.json()) as {
        messages?: Array<{ id: string; type: string; text: string }>;
        error?: string;
      };
      const transcriptBody = (await transcriptResponse.json()) as {
        sessions?: Array<{ id: string; agentId: string | null }>;
        turns?: Turn[];
      };
      if (cancelled) return;
      const linked = new Set(
        (transcriptBody.sessions ?? []).filter((session) => session.agentId === leaf.agent.id).map((session) => session.id),
      );
      setError(conversationResponse.ok ? null : (conversationBody.error ?? "The Cursor log could not be loaded."));
      setRemote({
        conversation: conversationResponse.ok ? (conversationBody.messages ?? []) : [],
        turns: (transcriptBody.turns ?? []).filter((turn) => linked.has(turn.sessionId)),
      });
      setLoadedKey(`${seat}:${key}`);
    };
    void load();
    return () => {
      cancelled = true;
    };
    // `leaf` is read from this render. `key` already names which agent it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seat, key, taskId, version]);

  return { remote, error, loaded: loadedKey === `${seat}:${key}` };
}

function AgentLog({
  room,
  task,
  leaf,
  seat,
  canAct,
  version,
  onInstruct,
}: {
  room: Snapshot;
  task: Task;
  leaf: ReturnType<typeof agentLeaves>[number];
  seat: string | null;
  canAct: boolean;
  version: string;
  onInstruct: (agentId: string, taskId: string, text: string) => void;
}) {
  const { remote, error, loaded } = useAgentLog(seat, leaf, task.id, version);
  const signal = leafSignal(leaf, task.id, room.sessions, room.questions);
  const events =
    leaf.kind === "session"
      ? room.events.filter(
          (event) => event.taskId === task.id && (event.sessionId === leaf.session.id || event.agentSessionId === leaf.session.id),
        )
      : room.events.filter((event) => event.taskId === task.id && event.agentId === leaf.id);
  const lines = agentLogLines(remote.conversation, remote.turns, events);
  const status = leaf.kind === "session" ? `${leaf.session.source} · ${leaf.session.status}` : (leaf.agent.runStatus ?? leaf.agent.status);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-muted">
          <StatusMark signal={signal} />
          <span>{status}</span>
        </p>
        {leaf.kind === "live" ? (
          <a href={leaf.agent.url} target="_blank" rel="noreferrer" className="shrink-0 text-sm text-copper hover:underline">
            Open in Cursor
          </a>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-copper">
          {error}
        </p>
      ) : null}
      <section aria-label={`${leaf.name} log`} className="flex flex-col gap-2">
        {!loaded ? <p className="text-sm text-muted">Loading the log…</p> : null}
        {loaded && lines.length === 0 ? <p className="text-sm text-muted">No log yet.</p> : null}
        {loaded
          ? lines.map((line) => (
              <LogLine key={line.id} line={line} />
            ))
          : null}
      </section>
      {leaf.kind === "live" ? (
        <CommandForm name={leaf.name} agentId={leaf.agent.id} canAct={canAct} onInstruct={(text) => onInstruct(leaf.agent.id, task.id, text)} />
      ) : null}
    </div>
  );
}

function LogLine({ line }: { line: AgentLogLine }) {
  return (
    <article className="rounded-2xl bg-paper px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-copper">{line.role}</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{line.text}</p>
    </article>
  );
}

function CommandForm({
  name,
  agentId,
  canAct,
  onInstruct,
}: {
  name: string;
  agentId: string;
  canAct: boolean;
  onInstruct: (text: string) => void;
}) {
  const [text, setText] = useState("");

  return (
    <form
      className="flex flex-col gap-3 rounded-3xl border border-line bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const next = text.trim();
        if (!next || !canAct) return;
        onInstruct(next);
        setText("");
      }}
    >
      <label className="sr-only" htmlFor={`command-${agentId}`}>
        Command for {name}
      </label>
      <textarea
        id={`command-${agentId}`}
        value={text}
        maxLength={2000}
        rows={3}
        placeholder="Tell this agent what to do next"
        onChange={(event) => setText(event.target.value)}
        className="w-full resize-y rounded-2xl border border-line bg-paper px-3 py-2 text-sm text-foreground"
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs leading-5 text-muted">A running agent is steered. A finished agent starts another run.</p>
        <Button type="submit" disabled={!canAct || text.trim().length === 0}>
          Send
        </Button>
      </div>
    </form>
  );
}
