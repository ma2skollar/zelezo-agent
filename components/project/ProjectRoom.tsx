"use client";

import Link from "next/link";
import { useState } from "react";
import { canAnswerQuestion, canCreateTasks } from "@/lib/domain/lookup";
import { ActivityFeed } from "./ActivityFeed";
import { ConnectCursorKey } from "./ConnectCursorKey";
import { LiveCursorAgents } from "./LiveCursorAgents";
import { PresenceBar } from "./PresenceBar";
import { QuestionList } from "./QuestionList";
import { SetupPanel } from "./SetupPanel";
import { TaskBoard } from "./TaskBoard";
import { TranscriptPanel } from "./TranscriptPanel";
import { useRoom } from "./useRoom";
import { cn } from "@/lib/utils";

const tabs = [
  { id: "tasks", label: "Tasks" },
  { id: "logs", label: "Logs" },
  { id: "agents", label: "Agents" },
  { id: "activity", label: "Activity" },
  { id: "setup", label: "Setup" },
] as const;

type TabId = (typeof tabs)[number]["id"];

export function ProjectRoom({ personId, platformAdmin }: { personId: string; platformAdmin: boolean }) {
  const seat = personId;
  const [tab, setTab] = useState<TabId>("tasks");
  const { snapshot, connected, error, send } = useRoom(seat);

  const canAct = Boolean(connected && snapshot);
  const seated = snapshot?.people.find((person) => person.id === seat);
  const canAddTasks = Boolean(canAct && canCreateTasks(seated?.role));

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
                {snapshot?.project.client || snapshot?.project.name || "Project"}
              </h1>
              <p className="text-sm text-muted">{snapshot?.project.name || "Project"}</p>
            </div>
            <div className="flex items-center gap-4">
              {platformAdmin ? (
                <Link href="/admin" className="text-sm text-muted">
                  People
                </Link>
              ) : null}
              <Link href="/account" className="text-sm text-muted">
                Account
              </Link>
              <form action="/api/auth/logout" method="post">
                <button type="submit" className="text-sm text-muted">
                  Sign out
                </button>
              </form>
              <p className="text-sm" role="status">
                <span className={cn("mr-2 inline-block size-2 rounded-full", connected ? "bg-sage" : "bg-copper")} aria-hidden />
                {connected ? "Live" : "Reconnecting"}
              </p>
            </div>
          </div>
          {snapshot ? <PresenceBar people={snapshot.people} presence={snapshot.presence} seat={seat} /> : null}
        </div>
      </header>

      {seated && snapshot ? (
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
          <p role="alert" className="text-sm text-copper-deep">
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
                  onCreate={(title) => send({ type: "create_task", title })}
                  onAssign={(taskId, assigneeId, agentId, assigneeIds) =>
                    send({ type: "assign", taskId, assigneeId, agentId, assigneeIds })
                  }
                  onStart={(taskId, credentialId, model) => send({ type: "start_agent", taskId, credentialId, model })}
                  onAnswer={(questionId, text) => send({ type: "answer", questionId, text })}
                  canAnswer={(questionPersonId) => Boolean(canAct && canAnswerQuestion(seated, questionPersonId))}
                />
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
                  onCreate={(title) => send({ type: "create_task", title })}
                  onAssign={(taskId, assigneeId, agentId, assigneeIds) =>
                    send({ type: "assign", taskId, assigneeId, agentId, assigneeIds })
                  }
                  onStart={(taskId, credentialId, model) => send({ type: "start_agent", taskId, credentialId, model })}
                  onAnswer={(questionId, text) => send({ type: "answer", questionId, text })}
                  canAnswer={(questionPersonId) => Boolean(canAct && canAnswerQuestion(seated, questionPersonId))}
                />
              ) : null}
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
