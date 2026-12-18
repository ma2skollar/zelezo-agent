"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { people, roleLabel, seatIds } from "@/lib/domain/catalog";
import { canAnswerQuestion, canCreateTasks, canManage } from "@/lib/domain/lookup";
import { ActivityFeed } from "./ActivityFeed";
import { BudgetPanel } from "./BudgetPanel";
import { ConnectCursorKey } from "./ConnectCursorKey";
import { EmailInbox } from "./EmailInbox";
import { LiveCursorAgents } from "./LiveCursorAgents";
import { PresenceBar } from "./PresenceBar";
import { QuestionList } from "./QuestionList";
import { SetupPanel } from "./SetupPanel";
import { TaskBoard } from "./TaskBoard";
import { TranscriptPanel } from "./TranscriptPanel";
import { useRoom } from "./useRoom";
import { cn } from "@/lib/utils";

const SEAT_KEY = "zelezo-seat";
const tabs = [
  { id: "tasks", label: "Tasks" },
  { id: "emails", label: "Emails" },
  { id: "budget", label: "Budget" },
  { id: "logs", label: "Logs" },
  { id: "agents", label: "Agents" },
  { id: "activity", label: "Activity" },
  { id: "setup", label: "Setup" },
] as const;

type TabId = (typeof tabs)[number]["id"];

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

export function ProjectRoom() {
  const seat = useSyncExternalStore(subscribeToSeat, readSeat, emptySeat);
  const [tab, setTab] = useState<TabId>("tasks");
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
  const canAddTasks = Boolean(canAct && canCreateTasks(seated?.role));
  const canManageMail = Boolean(canAct && canManage(seated));

  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="sticky top-0 z-10 border-b border-line bg-background px-4 py-2 backdrop-blur sm:px-6 sm:py-3">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <Link href="/" className="text-sm text-muted">
                zelezo
              </Link>
              <h1 className="break-words font-display text-2xl leading-tight sm:text-3xl">
                {snapshot?.project.client ?? "Hausverwaltung Lindenhof"}
              </h1>
              <p className="text-sm text-muted">{snapshot?.project.name ?? "Email module"}</p>
            </div>
            <p className="text-sm" role="status">
              <span className={cn("mr-2 inline-block size-2 rounded-full", connected ? "bg-sage" : "bg-copper")} aria-hidden />
              {connected ? "Live" : "Reconnecting"}
            </p>
          </div>
          {snapshot ? (
            <PresenceBar people={snapshot.people} presence={snapshot.presence} seat={seat} onSit={sit} />
          ) : null}
        </div>
      </header>

      {!seat ? (
        <div className="border-b border-line bg-card px-4 py-4 sm:px-6">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-xl text-sm leading-6">Which seat is this laptop? A second laptop can pick another seat and see the same room.</p>
            <div className="flex flex-wrap gap-2">
              {people.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => sit(person.id)}
                  className="h-10 rounded-full bg-ink px-4 text-sm text-card"
                >
                  Sit as {person.name}
                  <span className="ml-2 opacity-70">{roleLabel(person.role)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {seat && seated && snapshot ? (
        <ConnectCursorKey
          person={seated}
          connected={snapshot.cursorSync.connectedPersonIds.includes(seat)}
          canAct={canAct}
          onConnect={(apiKey) => send({ type: "connect_cursor", apiKey })}
          onDisconnect={() => send({ type: "disconnect_cursor" })}
        />
      ) : null}

      <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6">
        {error ? (
          <p role="alert" className="rounded-2xl border border-copper bg-card px-4 py-3 text-sm text-copper-deep">
            {error}
          </p>
        ) : null}
        {!snapshot ? <p className="text-muted">Connecting to the room…</p> : null}
        {snapshot ? (
          <>
            <section className="rounded-[28px] border border-line bg-card px-5 py-5 sm:px-6">
              <p className="text-xs font-medium uppercase tracking-wide text-copper-deep">Client request</p>
              <p className="mt-2 max-w-3xl break-words text-lg leading-8">{snapshot.project.request}</p>
            </section>
            <QuestionList
              room={snapshot}
              seat={seat}
              canAct={canAct}
              canAnswer={(questionPersonId) => Boolean(canAct && canAnswerQuestion(seated, questionPersonId))}
              onAnswer={(questionId, text) => send({ type: "answer", questionId, text })}
            />
            <div className="flex gap-1 lg:hidden" role="tablist" aria-label="Project">
              {tabs.map((item) => {
                const selected = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "h-9 flex-1 rounded-full text-sm",
                      selected ? "bg-ink text-card" : "bg-paper text-ink",
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <div className="hidden min-w-0 gap-6 lg:grid lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)]">
              <div className="flex min-w-0 flex-col gap-8">
                <TaskBoard
                  room={snapshot}
                  seat={seat}
                  canAct={canAct}
                  canCreate={canAddTasks}
                  credentials={snapshot.credentials}
                  roomError={error}
                  onCreate={(title) => send({ type: "create_task", title })}
                  onAssign={(taskId, assigneeId, agentId, assigneeIds) =>
                    send({ type: "assign", taskId, assigneeId, agentId, assigneeIds })
                  }
                  onStart={(taskId, credentialId, model) => send({ type: "start_agent", taskId, credentialId, model })}
                  onAnswer={(questionId, text) => send({ type: "answer", questionId, text })}
                  canAnswer={(questionPersonId) => Boolean(canAct && canAnswerQuestion(seated, questionPersonId))}
                />
                <EmailInbox
                  room={snapshot}
                  canManage={canManageMail}
                  onCreate={(emailId) => send({ type: "create_from_email", emailId })}
                  onLink={(emailId, taskId) => send({ type: "link_email", emailId, taskId })}
                  onTriage={(emailId, triage) => send({ type: "triage_email", emailId, triage })}
                />
                <BudgetPanel room={snapshot} person={seated} />
                <ActivityFeed room={snapshot} />
                <SetupPanel
                  seat={seat}
                  credentials={snapshot.credentials}
                  tokens={snapshot.tokens}
                  onSaved={() => undefined}
                />
              </div>
              <div className="flex min-w-0 flex-col gap-8">
                <LiveCursorAgents
                  room={snapshot}
                  seat={seat}
                  seated={seated}
                  canAct={canAct}
                  onClaim={(cursorAgentId, ownerId) => send({ type: "claim_agent", cursorAgentId, ownerId })}
                />
                <TranscriptPanel room={snapshot} seat={seat} />
              </div>
            </div>
            <div className="min-w-0 lg:hidden">
              {tab === "tasks" ? (
                <TaskBoard
                  room={snapshot}
                  seat={seat}
                  canAct={canAct}
                  canCreate={canAddTasks}
                  credentials={snapshot.credentials}
                  roomError={error}
                  onCreate={(title) => send({ type: "create_task", title })}
                  onAssign={(taskId, assigneeId, agentId, assigneeIds) =>
                    send({ type: "assign", taskId, assigneeId, agentId, assigneeIds })
                  }
                  onStart={(taskId, credentialId, model) => send({ type: "start_agent", taskId, credentialId, model })}
                  onAnswer={(questionId, text) => send({ type: "answer", questionId, text })}
                  canAnswer={(questionPersonId) => Boolean(canAct && canAnswerQuestion(seated, questionPersonId))}
                />
              ) : null}
              {tab === "emails" ? (
                <EmailInbox
                  room={snapshot}
                  canManage={canManageMail}
                  onCreate={(emailId) => send({ type: "create_from_email", emailId })}
                  onLink={(emailId, taskId) => send({ type: "link_email", emailId, taskId })}
                  onTriage={(emailId, triage) => send({ type: "triage_email", emailId, triage })}
                />
              ) : null}
              {tab === "budget" ? <BudgetPanel room={snapshot} person={seated} /> : null}
              {tab === "logs" ? <TranscriptPanel room={snapshot} seat={seat} /> : null}
              {tab === "agents" ? (
                <LiveCursorAgents
                  room={snapshot}
                  seat={seat}
                  seated={seated}
                  canAct={canAct}
                  onClaim={(cursorAgentId, ownerId) => send({ type: "claim_agent", cursorAgentId, ownerId })}
                />
              ) : null}
              {tab === "activity" ? <ActivityFeed room={snapshot} /> : null}
              {tab === "setup" ? (
                <SetupPanel
                  seat={seat}
                  credentials={snapshot.credentials}
                  tokens={snapshot.tokens}
                  onSaved={() => undefined}
                />
              ) : null}
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
