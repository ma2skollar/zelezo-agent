"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/domain/catalog";
import { isLaunchFailure } from "@/lib/domain/dispatch";
import { formatTokens, formatWhen } from "@/lib/domain/format";
import { NEW_CURSOR_AGENT, peopleNames } from "@/lib/domain/lookup";
import { statusLabel } from "@/lib/domain/status";
import type { CredentialView, Question, RoomEvent, Snapshot, Task, TaskStatus, Turn } from "@/lib/domain/types";
import { agentLeaves, leafSignal, peopleIdsOnTask, personSignal, sessionIdsForLeaf, taskSignal, type AgentLeaf, type WorkSignal } from "@/lib/domain/work";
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

type SessionLog = { turns: Turn[]; nextCursor: string | null; error: string | null };

async function readSessionLog(seat: string, sessionId: string, before?: string): Promise<SessionLog> {
  const params = new URLSearchParams({ limit: "200" });
  if (before) params.set("before", before);
  try {
    const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}?${params}`, {
      headers: { "x-zelezo-person": seat },
    });
    const body = (await response.json()) as { turns?: Turn[]; nextCursor?: string | null; error?: string };
    if (!response.ok) return { turns: [], nextCursor: null, error: body.error ?? "The log could not be loaded." };
    return { turns: body.turns ?? [], nextCursor: body.nextCursor ?? null, error: null };
  } catch {
    return { turns: [], nextCursor: null, error: "The log could not be loaded." };
  }
}

function orderedTurns(pages: Record<string, SessionLog>): Turn[] {
  const seen = new Set<string>();
  const turns: Turn[] = [];
  for (const page of Object.values(pages)) {
    for (const turn of page.turns) {
      if (seen.has(turn.id)) continue;
      seen.add(turn.id);
      turns.push(turn);
    }
  }
  turns.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.seq - b.seq);
  return turns;
}

function useAgentLogs(seat: string | null, sessionIds: string[], version: string) {
  const [record, setRecord] = useState<{ stamp: string; pages: Record<string, SessionLog> }>({ stamp: "", pages: {} });
  const [olderPending, setOlderPending] = useState<string | null>(null);
  const key = sessionIds.slice().sort().join("\n");
  const stamp = seat && key ? `${seat}:${key}` : "";
  const generation = useRef(0);
  const fresh = record.stamp === stamp;
  const pages = fresh ? record.pages : {};
  const loading = Boolean(stamp) && !fresh;
  const loadingOlder = fresh && olderPending === stamp;

  useEffect(() => {
    if (!seat || !stamp) return;
    const ticket = ++generation.current;
    let cancelled = false;
    void Promise.all(key.split("\n").map(async (sessionId) => [sessionId, await readSessionLog(seat, sessionId)] as const)).then((rows) => {
      if (cancelled || ticket !== generation.current) return;
      setRecord({ stamp, pages: Object.fromEntries(rows) });
      setOlderPending(null);
    });
    return () => {
      cancelled = true;
    };
  }, [seat, key, stamp, version]);

  const turns = orderedTurns(pages);
  const hasOlder = Object.values(pages).some((page) => page.nextCursor);
  const error = turns.length === 0 ? (Object.values(pages).find((page) => page.error)?.error ?? null) : null;

  async function older() {
    if (!seat || !fresh || !hasOlder || loadingOlder) return;
    const ticket = generation.current;
    const requestStamp = stamp;
    setOlderPending(requestStamp);
    try {
      const rows = await Promise.all(
        Object.entries(pages).map(async ([sessionId, page]) => {
          if (!page.nextCursor) return [sessionId, page] as const;
          const olderPage = await readSessionLog(seat, sessionId, page.nextCursor);
          if (olderPage.error) return [sessionId, { ...page, error: olderPage.error }] as const;
          return [sessionId, { turns: [...olderPage.turns, ...page.turns], nextCursor: olderPage.nextCursor, error: null }] as const;
        }),
      );
      if (ticket !== generation.current) return;
      setRecord({ stamp: requestStamp, pages: Object.fromEntries(rows) });
    } finally {
      if (ticket === generation.current) setOlderPending((current) => (current === requestStamp ? null : current));
    }
  }

  return { turns, loading, error, hasOlder, loadingOlder, older };
}

function questionsForLeaf(leaf: AgentLeaf, taskId: string, questions: Question[], sessions: Snapshot["sessions"]): Question[] {
  const sessionIds = new Set(sessionIdsForLeaf(leaf, taskId, sessions));
  return questions.filter((question) => {
    if (question.taskId !== taskId) return false;
    if (question.sessionId && sessionIds.has(question.sessionId)) return true;
    if (leaf.kind === "live") return question.agentId === leaf.id;
    return leaf.session.agentId !== null && question.agentId === leaf.session.agentId;
  });
}

function leafOnTask(room: Snapshot, task: Task, personId: string, leafId: string): AgentLeaf | null {
  return agentLeaves(task, personId, room.sessions, room.liveAgents).find((leaf) => leaf.id === leafId) ?? null;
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
  const pickedPersonId = picked.level === "agents" || picked.level === "log" ? picked.personId : null;
  const pickedPerson = pickedPersonId ? (room.people.find((person) => person.id === pickedPersonId) ?? null) : null;
  const pickedLeaf =
    picked.level === "log" && pickedTask && pickedPerson ? leafOnTask(room, pickedTask, pickedPerson.id, picked.leafId) : null;
  const depth: Depth =
    picked.level !== "tasks" && !pickedTask
      ? { level: "tasks" }
      : (picked.level === "agents" || picked.level === "log") && !pickedPerson
        ? { level: "people", taskId: picked.taskId }
        : picked.level === "log" && !pickedLeaf
          ? { level: "agents", taskId: picked.taskId, personId: picked.personId }
          : picked;
  const openTask = depth.level === "tasks" ? null : pickedTask;
  const openPerson = depth.level === "agents" || depth.level === "log" ? pickedPerson : null;
  const openLeaf = depth.level === "log" ? pickedLeaf : null;

  const heading =
    depth.level === "log" && openLeaf
      ? openLeaf.name
      : depth.level === "agents" && openPerson
        ? openPerson.name
        : depth.level === "people" && openTask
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
            {openPerson && openTask ? (
              <>
                <span aria-hidden>/</span>
                {openLeaf ? (
                  <button
                    type="button"
                    className="max-w-64 truncate hover:text-foreground"
                    onClick={() => setDepth({ level: "agents", taskId: openTask.id, personId: openPerson.id })}
                  >
                    {openPerson.name}
                  </button>
                ) : (
                  <span className="text-foreground">{openPerson.name}</span>
                )}
              </>
            ) : null}
            {openLeaf ? (
              <>
                <span aria-hidden>/</span>
                <span className="max-w-64 truncate text-foreground">{openLeaf.name}</span>
              </>
            ) : null}
          </nav>
          <h2 className="mt-1 truncate text-2xl font-medium tracking-tight">{heading}</h2>
          {depth.level === "tasks" ? (
            <p className="mt-1 max-w-xl text-sm leading-6 text-muted">
              Three dots means an agent is working. An exclamation mark means it is waiting on someone. A check means the run finished.
            </p>
          ) : null}
          {depth.level === "agents" ? (
            <p className="mt-1 max-w-xl text-sm leading-6 text-muted">Open an agent to read its model log.</p>
          ) : null}
        </div>
        {depth.level === "tasks" ? (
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

      {depth.level === "tasks" ? (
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
              const ids = task.assigneeIds.length > 0 ? task.assigneeIds : task.assigneeId ? [task.assigneeId] : [];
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

      {depth.level === "people" && openTask ? (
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

      {depth.level === "agents" && openTask && openPerson ? (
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
          onInstruct={onInstruct}
          onOpenLog={(leafId) => setDepth({ level: "log", taskId: openTask.id, personId: openPerson.id, leafId })}
        />
      ) : null}

      {depth.level === "log" && openTask && openPerson && openLeaf ? (
        <AgentLog
          room={room}
          task={openTask}
          leaf={openLeaf}
          preview={turns[openTask.id] ?? []}
          seat={seat}
          canAct={canAct}
          version={version}
          canAnswer={canAnswer}
          onAnswer={onAnswer}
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
          setNote("Add a Cursor API key on Account before launching or sending to Grok Build.");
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
  onInstruct,
  onOpenLog,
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
  onInstruct: (agentId: string, taskId: string, text: string) => void;
  onOpenLog: (leafId: string) => void;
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
          const ownIds = new Set(sessionIdsForLeaf(leaf, task.id, room.sessions));
          const backdrop = newestText(turns.filter((turn) => ownIds.has(turn.sessionId)));
          if (leaf.kind === "session") {
            return (
              <TileShell key={leaf.id} signal={signal} backdrop={backdrop} label={`${leaf.name}, ${signal}`} tall onOpen={() => onOpenLog(leaf.id)}>
                <h3 className="text-lg font-medium">{leaf.name}</h3>
                <p className="mt-1 text-sm text-muted">
                  {leaf.session.source} · {leaf.session.status}
                </p>
              </TileShell>
            );
          }
          return (
            <AgentCommand
              key={leaf.id}
              name={leaf.name}
              agentId={leaf.agent.id}
              url={leaf.agent.url}
              runStatus={leaf.agent.runStatus ?? leaf.agent.status}
              signal={signal}
              backdrop={backdrop}
              canAct={canAct}
              onOpen={() => onOpenLog(leaf.id)}
              onInstruct={(text) => onInstruct(leaf.agent.id, task.id, text)}
            />
          );
        })}
      </div>
    </div>
  );
}

function AgentCommand({
  name,
  agentId,
  url,
  runStatus,
  signal,
  backdrop,
  canAct,
  onOpen,
  onInstruct,
}: {
  name: string;
  agentId: string;
  url: string;
  runStatus: string;
  signal: WorkSignal;
  backdrop: string;
  canAct: boolean;
  onOpen: () => void;
  onInstruct: (text: string) => void;
}) {
  const [text, setText] = useState("");

  return (
    <article aria-label={`${name}, ${signal}`} className={cn("overflow-hidden rounded-3xl border bg-card", frame(signal))}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open log for ${name}`}
        className="relative block h-28 w-full border-b border-line text-left"
      >
        <p aria-hidden className="line-clamp-4 p-4 pr-16 font-mono text-[12px] leading-5 text-muted">
          {backdrop || "No model log yet"}
        </p>
        <span className="absolute right-3 top-3">
          <StatusMark signal={signal} />
        </span>
      </button>
      <form
        className="flex flex-col gap-3 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          const next = text.trim();
          if (!next || !canAct) return;
          onInstruct(next);
          setText("");
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-lg font-medium">{name}</h3>
            <p className="mt-1 truncate font-mono text-xs text-muted">{agentId}</p>
            <p className="mt-1 text-sm text-muted">{runStatus}</p>
          </div>
          <div className="flex shrink-0 gap-3">
            <button type="button" onClick={onOpen} className="text-sm text-copper hover:underline">
              Log
            </button>
            <a href={url} target="_blank" rel="noreferrer" className="text-sm text-copper hover:underline">
              Open
            </a>
          </div>
        </div>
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
    </article>
  );
}

function AgentLog({
  room,
  task,
  leaf,
  preview,
  seat,
  canAct,
  version,
  canAnswer,
  onAnswer,
  onInstruct,
}: {
  room: Snapshot;
  task: Task;
  leaf: AgentLeaf;
  preview: Turn[];
  seat: string | null;
  canAct: boolean;
  version: string;
  canAnswer: (questionPersonId: string) => boolean;
  onAnswer: (questionId: string, text: string) => void;
  onInstruct: (agentId: string, taskId: string, text: string) => void;
}) {
  const sessionIds = sessionIdsForLeaf(leaf, task.id, room.sessions);
  const logs = useAgentLogs(seat, sessionIds, version);
  const previewTurns = preview.filter((turn) => sessionIds.includes(turn.sessionId));
  const shown = logs.turns.length > 0 ? logs.turns : logs.loading ? previewTurns : [];
  const related = questionsForLeaf(leaf, task.id, room.questions, room.sessions);
  const detail =
    leaf.kind === "session"
      ? `${leaf.session.provider} · ${leaf.session.model} · ${leaf.session.source} · ${leaf.session.status}`
      : `${leaf.agent.runStatus ?? leaf.agent.status}`;

  return (
    <div className="flex flex-col gap-4">
      <QuestionList
        room={{ ...room, questions: related }}
        seat={seat}
        canAct={canAct}
        canAnswer={canAnswer}
        onAnswer={onAnswer}
        taskId={task.id}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{detail}</p>
        {leaf.kind === "live" ? (
          <a href={leaf.agent.url} target="_blank" rel="noreferrer" className="text-sm text-copper hover:underline">
            Open
          </a>
        ) : null}
      </div>
      {leaf.kind === "live" ? (
        <article className="rounded-3xl border border-line bg-card p-4">
          <p className="mb-3 truncate font-mono text-xs text-muted">{leaf.agent.id}</p>
          <CommandBox name={leaf.name} agentId={leaf.agent.id} canAct={canAct} onInstruct={(text) => onInstruct(leaf.agent.id, task.id, text)} />
        </article>
      ) : null}
      <section aria-label="Model log" className="flex flex-col gap-3">
        {!seat ? <p className="text-sm text-muted">Pick a seat to read logs.</p> : null}
        {logs.error && shown.length === 0 ? (
          <p role="alert" className="text-sm text-copper-deep">
            {logs.error}
          </p>
        ) : null}
        {logs.hasOlder ? (
          <button type="button" onClick={() => void logs.older()} disabled={logs.loadingOlder} className="self-start text-sm text-copper-deep disabled:opacity-50">
            {logs.loadingOlder ? "Loading older turns…" : "Load older turns"}
          </button>
        ) : null}
        {shown.length === 0 && !logs.loading && !logs.error ? <p className="text-sm text-muted">No model log yet.</p> : null}
        {shown.length === 0 && logs.loading ? <p className="text-sm text-muted">Loading the log…</p> : null}
        <ol className="flex flex-col gap-2">
          {shown.map((turn) => (
            <li key={turn.id} className="rounded-2xl bg-paper px-4 py-3">
              <p className="text-xs font-medium uppercase tracking-wide text-copper-deep">
                {turn.role}
                {turn.toolName ? ` · ${turn.toolName}` : ""}
                {turn.model ? ` · ${turn.model}` : ""}
                <span className="ml-2 font-normal normal-case tracking-normal text-muted">{formatWhen(turn.createdAt)}</span>
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{turn.content}</p>
              {turn.inputTokens != null || turn.outputTokens != null ? (
                <p className="mt-2 text-xs text-muted">
                  {turn.inputTokens != null ? `${formatTokens(turn.inputTokens)} in` : ""}
                  {turn.inputTokens != null && turn.outputTokens != null ? " · " : ""}
                  {turn.outputTokens != null ? `${formatTokens(turn.outputTokens)} out` : ""}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function CommandBox({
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
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const next = text.trim();
        if (!next || !canAct) return;
        onInstruct(next);
        setText("");
      }}
    >
      <label className="sr-only" htmlFor={`log-command-${agentId}`}>
        Command for {name}
      </label>
      <textarea
        id={`log-command-${agentId}`}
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
