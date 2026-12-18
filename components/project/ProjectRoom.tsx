"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { canManage, canSteerTask, roleLabel } from "@/lib/domain/access";
import { people, seatIds } from "@/lib/domain/catalog";
import { ActivityFeed } from "./ActivityFeed";
import { AgentPanel } from "./AgentPanel";
import { BudgetPanel } from "./BudgetPanel";
import { EmailInbox } from "./EmailInbox";
import { PresenceBar } from "./PresenceBar";
import { PullList } from "./PullList";
import { QuestionList } from "./QuestionList";
import { TaskBoard } from "./TaskBoard";
import { useRoom } from "./useRoom";
import { cn } from "@/lib/utils";

const SEAT_KEY = "zelezo-seat";
const tabs = [
  { id: "tasks", label: "Tasks" },
  { id: "emails", label: "Emails" },
  { id: "agents", label: "Agents" },
  { id: "budget", label: "Budget" },
  { id: "pulls", label: "Pull requests" },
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

  const person = snapshot?.people.find((item) => item.id === seat);
  const canAct = Boolean(person && connected && snapshot);
  const manage = canManage(person);

  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="sticky top-0 z-10 border-b border-line bg-background px-4 py-2 sm:px-6 sm:py-3">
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
          {snapshot ? (
            <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Project">
              {tabs.map((item) => {
                const selected = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setTab(item.id)}
                    className={cn("h-9 shrink-0 rounded-full px-4 text-sm", selected ? "bg-ink text-card" : "bg-paper text-ink")}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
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
                  <span className="ml-2 text-xs opacity-80">{roleLabel(person.role)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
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
              canAct={canAct}
              onAnswer={(questionId, text) => send({ type: "answer", questionId, text })}
            />
            <p className="text-sm text-muted">
              {snapshot.tasks
                .filter((task) => task.status === "in_progress")
                .map((task) => `${snapshot.people.find((member) => member.id === task.assigneeId)?.name ?? "Someone"} · ${task.title}`)
                .join("   ")}
            </p>
            {tab === "tasks" ? (
              <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)]">
                <div className="flex min-w-0 flex-col gap-8">
                  <TaskBoard
                    room={snapshot}
                    canAct={canAct}
                    canCreate={manage}
                    canAssign={(task) => canSteerTask(person, task)}
                    onCreate={(title) => send({ type: "create_task", title })}
                    onAssign={(taskId, assigneeId, agentId) => send({ type: "assign", taskId, assigneeId, agentId })}
                  />
                  <ActivityFeed room={snapshot} />
                </div>
                <AgentPanel room={snapshot} activity={snapshot.activity} />
              </div>
            ) : null}
            {tab === "emails" ? (
              <EmailInbox
                room={snapshot}
                canManage={manage}
                onCreate={(emailId) => send({ type: "create_from_email", emailId })}
                onLink={(emailId, taskId) => send({ type: "link_email", emailId, taskId })}
                onTriage={(emailId, triage) => send({ type: "triage_email", emailId, triage })}
              />
            ) : null}
            {tab === "agents" ? <AgentPanel room={snapshot} activity={snapshot.activity} /> : null}
            {tab === "budget" ? <BudgetPanel room={snapshot} person={person} /> : null}
            {tab === "pulls" ? <PullList room={snapshot} person={person} /> : null}
          </>
        ) : null}
      </main>
    </div>
  );
}
