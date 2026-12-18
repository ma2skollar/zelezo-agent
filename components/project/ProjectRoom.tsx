"use client";

import Link from "next/link";
import { useState } from "react";
import { canAnswerQuestion } from "@/lib/domain/lookup";
import type { TaskStatus } from "@/lib/domain/types";
import { cn } from "@/lib/utils";
import { ActivityFeed } from "./ActivityFeed";
import { BudgetPanel } from "./BudgetPanel";
import { ConnectCursorKey } from "./ConnectCursorKey";
import { LiveCursorAgents } from "./LiveCursorAgents";
import { PresenceBar } from "./PresenceBar";
import { SetupPanel } from "./SetupPanel";
import { TaskCanvas } from "./TaskCanvas";
import { TranscriptPanel } from "./TranscriptPanel";
import { useRoom } from "./useRoom";

const boardSections: TaskStatus[] = ["in_progress", "needs_input", "up_next", "done"];

const pageSections = [
  { id: "activity", label: "Activity" },
  { id: "budget", label: "Budget" },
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
  budget: "Budget",
  agents: "Agents",
  logs: "Logs",
  request: "Request",
  setup: "Setup",
};

function isBoard(section: SectionId): section is TaskStatus {
  return boardSections.includes(section as TaskStatus);
}

export function ProjectRoom({ personId, platformAdmin }: { personId: string; platformAdmin: boolean }) {
  const seat = personId;
  const [section, setSection] = useState<SectionId>("in_progress");
  const [boardKey, setBoardKey] = useState(0);
  const { snapshot, connected, error, send } = useRoom(seat);

  const canAct = Boolean(connected && snapshot);
  const seated = snapshot?.people.find((person) => person.id === seat);
  const projectTitle = snapshot?.project.client || snapshot?.project.name || "Project";
  const counts = Object.fromEntries(boardSections.map((status) => [status, snapshot?.tasks.filter((task) => task.status === status).length ?? 0])) as Record<
    TaskStatus,
    number
  >;

  const accountLinks = (
    <div className="flex items-center gap-3 text-sm text-muted">
      {platformAdmin ? (
        <Link href="/admin" className="hover:text-foreground">
          People
        </Link>
      ) : null}
      <Link href="/account" className="hover:text-foreground">
        Account
      </Link>
      <form action="/api/auth/logout" method="post">
        <button type="submit" className="hover:text-foreground">
          Sign out
        </button>
      </form>
    </div>
  );

  const nav = (
    <nav aria-label="Project" className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {boardSections.map((id) => (
        <SectionButton
          key={id}
          id={id}
          label={sectionLabel[id]}
          count={counts[id]}
          selected={section === id}
          onSelect={(next) => {
            setSection(next);
            setBoardKey((value) => value + 1);
          }}
        />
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
          <p className="mt-2 truncate font-medium leading-6">{projectTitle}</p>
          {snapshot?.project.name && snapshot.project.name !== projectTitle ? (
            <p className="truncate text-sm text-muted">{snapshot.project.name}</p>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2">{nav}</div>
        <div className="border-t border-line px-2 py-3">
          <div className="mb-2 flex items-center justify-between gap-2 px-3">
            <p className="flex items-center gap-2 text-xs text-muted" role="status">
              <span className={cn("size-1.5 rounded-full", connected ? "bg-sage" : "bg-copper")} aria-hidden />
              {connected ? "Live" : "Reconnecting"}
            </p>
          </div>
          <div className="mb-3 px-3">{accountLinks}</div>
          {snapshot ? <PresenceBar people={snapshot.people} presence={snapshot.presence} seat={seat} layout="stack" /> : null}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 border-b border-line bg-background/90 px-4 py-3 backdrop-blur md:hidden">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <Link href="/" className="text-sm text-muted">
                zelezo
              </Link>
              <p className="truncate font-medium">{projectTitle}</p>
            </div>
            <p className="shrink-0 text-xs text-muted" role="status">
              <span className={cn("mr-1.5 inline-block size-1.5 rounded-full", connected ? "bg-sage" : "bg-copper")} aria-hidden />
              {connected ? "Live" : "Reconnecting"}
            </p>
          </div>
          <div className="mb-3">{accountLinks}</div>
          {nav}
          {snapshot ? (
            <div className="mt-3">
              <PresenceBar people={snapshot.people} presence={snapshot.presence} seat={seat} />
            </div>
          ) : null}
        </header>

        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
          {error ? (
            <p role="alert" className="rounded-2xl border border-copper bg-card px-4 py-3 text-sm text-copper">
              {error}
            </p>
          ) : null}
          {!snapshot ? <p className="text-muted">Connecting to the room…</p> : null}
          {snapshot && isBoard(section) ? (
            <TaskCanvas
              key={`${section}:${boardKey}`}
              room={snapshot}
              seat={seat}
              section={section}
              canAct={canAct}
              credentials={snapshot.credentials}
              onCreate={(taskTitle) => send({ type: "create_task", title: taskTitle })}
              roomError={error}
              onAssign={(taskId, assigneeId, agentId, assigneeIds) => send({ type: "assign", taskId, assigneeId, agentId, assigneeIds })}
              onStart={(taskId, credentialId, model) => send({ type: "start_agent", taskId, credentialId, model })}
              onAnswer={(questionId, text) => send({ type: "answer", questionId, text })}
              onInstruct={(agentId, taskId, text) => send({ type: "instruct", agentId, taskId, text })}
              canAnswer={(questionPersonId) => Boolean(canAct && canAnswerQuestion(seated, questionPersonId))}
            />
          ) : null}
          {snapshot && section === "activity" ? <ActivityFeed room={snapshot} /> : null}
          {snapshot && section === "budget" ? <BudgetPanel room={snapshot} person={seated} /> : null}
          {snapshot && section === "agents" && seated ? (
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
          {snapshot && section === "logs" ? <TranscriptPanel room={snapshot} seat={seat} /> : null}
          {snapshot && section === "request" ? (
            <section className="max-w-3xl">
              <h2 className="text-2xl font-medium tracking-tight">Request</h2>
              <p className="mt-4 text-lg leading-8">{snapshot.project.request || "No client request yet."}</p>
            </section>
          ) : null}
          {snapshot && section === "setup" ? (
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
