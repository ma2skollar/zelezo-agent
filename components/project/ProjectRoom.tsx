"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { people, roleLabel, seatIds } from "@/lib/domain/catalog";
import { canAnswerQuestion } from "@/lib/domain/lookup";
import type { TaskStatus } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { ActivityFeed } from "./ActivityFeed";
import { ConnectCursorKey } from "./ConnectCursorKey";
import { LiveCursorAgents } from "./LiveCursorAgents";
import { PresenceBar } from "./PresenceBar";
import { SetupPanel } from "./SetupPanel";
import { TaskCanvas } from "./TaskCanvas";
import { TranscriptPanel } from "./TranscriptPanel";
import { useRoom } from "./useRoom";

const SEAT_KEY = "zelezo-seat";

const boardSections: TaskStatus[] = ["in_progress", "needs_input", "up_next", "done"];

const pageSections = [
  { id: "activity", label: "Activity" },
  { id: "agents", label: "Agents" },
  { id: "logs", label: "Logs" },
  { id: "request", label: "Request" },
  { id: "setup", label: "Setup" },
] as const;

type PageId = (typeof pageSections)[number]["id"];
type SectionId = TaskStatus | PageId;

const sectionLabel: Record<SectionId, string> = {
  in_progress: "In progress",
  needs_input: "Needs input",
  up_next: "Up next",
  done: "Finished",
  activity: "Activity",
  agents: "Agents",
  logs: "Logs",
  request: "Request",
  setup: "Setup",
};

function readSeat(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get("as");
  const stored = window.sessionStorage.getItem(SEAT_KEY);
  const next = fromUrl || stored;
  return next && seatIds.has(next) ? next : null;
}

function emptySeat(): null {
  return null;
}

function subscribeToSeat(onChange: () => void) {
  window.addEventListener("zelezo-seat", onChange);
  return () => window.removeEventListener("zelezo-seat", onChange);
}

function isBoard(section: SectionId): section is TaskStatus {
  return boardSections.includes(section as TaskStatus);
}

export function ProjectRoom() {
  const seat = useSyncExternalStore(subscribeToSeat, readSeat, emptySeat);
  const [section, setSection] = useState<SectionId>("in_progress");
  const { snapshot, connected, error, send } = useRoom(seat);

  function sit(personId: string) {
    window.sessionStorage.setItem(SEAT_KEY, personId);
    const url = new URL(window.location.href);
    url.searchParams.set("as", personId);
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new Event("zelezo-seat"));
  }

  const canAct = Boolean(seat && connected && snapshot);
  const seated = snapshot?.people.find((person) => person.id === seat);
  const counts = Object.fromEntries(boardSections.map((status) => [status, snapshot?.tasks.filter((task) => task.status === status).length ?? 0])) as Record<
    TaskStatus,
    number
  >;

  const nav = (
    <nav aria-label="Project" className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {boardSections.map((id) => (
        <SectionButton key={id} id={id} label={sectionLabel[id]} count={counts[id]} selected={section === id} onSelect={setSection} />
      ))}
      <div className="mx-1 h-6 w-px shrink-0 self-center bg-line md:my-3 md:h-px md:w-auto" />
      {pageSections.map((item) => (
        <SectionButton key={item.id} id={item.id} label={item.label} selected={section === item.id} onSelect={setSection} />
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-dvh bg-background">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-paper md:flex">
        <div className="px-4 py-5">
          <Link href="/" className="text-sm text-muted">
            zelezo
          </Link>
          <p className="mt-2 truncate font-medium leading-6">{snapshot?.project.client ?? "Hausverwaltung Lindenhof"}</p>
          <p className="truncate text-sm text-muted">{snapshot?.project.name ?? "Email module"}</p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2">{nav}</div>
        <div className="border-t border-line px-2 py-3">
          <p className="mb-2 flex items-center gap-2 px-3 text-xs text-muted" role="status">
            <span className={cn("size-1.5 rounded-full", connected ? "bg-sage" : "bg-copper")} aria-hidden />
            {connected ? "Live" : "Reconnecting"}
          </p>
          {snapshot ? (
            <PresenceBar people={snapshot.people} presence={snapshot.presence} seat={seat} onSit={sit} layout="stack" />
          ) : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 border-b border-line bg-background/90 px-4 py-3 backdrop-blur md:hidden">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <Link href="/" className="text-sm text-muted">
                zelezo
              </Link>
              <p className="truncate font-medium">{snapshot?.project.client ?? "Hausverwaltung Lindenhof"}</p>
            </div>
            <p className="shrink-0 text-xs text-muted" role="status">
              <span className={cn("mr-1.5 inline-block size-1.5 rounded-full", connected ? "bg-sage" : "bg-copper")} aria-hidden />
              {connected ? "Live" : "Reconnecting"}
            </p>
          </div>
          {nav}
          {snapshot ? (
            <div className="mt-3">
              <PresenceBar people={snapshot.people} presence={snapshot.presence} seat={seat} onSit={sit} />
            </div>
          ) : null}
        </header>

        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
          {error ? (
            <p role="alert" className="text-sm text-copper">
              {error}
            </p>
          ) : null}
          {!snapshot ? <p className="text-muted">Connecting to the room…</p> : null}
          {snapshot && !seat ? (
            <section className="max-w-xl">
              <h1 className="text-2xl font-medium tracking-tight">Which seat is this laptop?</h1>
              <p className="mt-2 text-sm leading-6 text-muted">A second laptop can pick another seat and see the same room.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {people.map((person) => (
                  <button key={person.id} type="button" onClick={() => sit(person.id)} className="h-10 rounded-full bg-foreground px-4 text-sm text-background">
                    Sit as {person.name}
                    <span className="ml-2 opacity-70">{roleLabel(person.role)}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          {snapshot && seat && isBoard(section) ? (
            <TaskCanvas
              key={section}
              room={snapshot}
              seat={seat}
              section={section}
              canAct={canAct}
              credentials={snapshot.credentials}
              onCreate={(taskTitle) => send({ type: "create_task", title: taskTitle })}
              onAssign={(taskId, assigneeId, agentId, assigneeIds) => send({ type: "assign", taskId, assigneeId, agentId, assigneeIds })}
              onStart={(taskId, credentialId, model) => send({ type: "start_agent", taskId, credentialId, model })}
              onAnswer={(questionId, text) => send({ type: "answer", questionId, text })}
              onInstruct={(agentId, taskId, text) => send({ type: "instruct", agentId, taskId, text })}
              canAnswer={(questionPersonId) => Boolean(canAct && canAnswerQuestion(seated, questionPersonId))}
            />
          ) : null}
          {snapshot && seat && section === "activity" ? <ActivityFeed room={snapshot} /> : null}
          {snapshot && seat && section === "agents" && seated ? (
            <div className="flex flex-col gap-8">
              <ConnectCursorKey
                person={seated}
                connected={snapshot.cursorSync.connectedPersonIds.includes(seat)}
                canAct={canAct}
                embedded
                onConnect={(apiKey) => send({ type: "connect_cursor", apiKey })}
                onDisconnect={() => send({ type: "disconnect_cursor" })}
              />
              <LiveCursorAgents
                room={snapshot}
                seat={seat}
                seated={seated}
                canAct={canAct}
                onClaim={(cursorAgentId, ownerId) => send({ type: "claim_agent", cursorAgentId, ownerId })}
              />
            </div>
          ) : null}
          {snapshot && seat && section === "logs" ? <TranscriptPanel room={snapshot} seat={seat} /> : null}
          {snapshot && seat && section === "request" ? (
            <section className="max-w-3xl">
              <h2 className="text-2xl font-medium tracking-tight">Request</h2>
              <p className="mt-4 text-lg leading-8">{snapshot.project.request}</p>
            </section>
          ) : null}
          {snapshot && seat && section === "setup" ? (
            <SetupPanel seat={seat} credentials={snapshot.credentials} tokens={snapshot.tokens} onSaved={() => undefined} />
          ) : null}
        </main>
      </div>
    </div>
  );
}

function SectionButton({
  id,
  label,
  count,
  selected,
  onSelect,
}: {
  id: SectionId;
  label: string;
  count?: number;
  selected: boolean;
  onSelect: (id: SectionId) => void;
}) {
  return (
    <button
      type="button"
      aria-current={selected ? "page" : undefined}
      onClick={() => onSelect(id)}
      className={cn(
        "flex h-9 shrink-0 items-center justify-between gap-3 rounded-xl px-3 text-sm md:w-full",
        selected ? "bg-card text-foreground" : "text-muted hover:bg-card/70 hover:text-foreground",
      )}
    >
      <span>{label}</span>
      {typeof count === "number" ? <span className="font-mono text-xs">{count}</span> : null}
    </button>
  );
}
