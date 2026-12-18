"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatWhen } from "@/lib/domain/format";
import { pileLabel, sortTenantMail, sortThread, type MailPile } from "@/lib/domain/mailSort";
import type { Email, Snapshot, Triage } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

const triageLabel: Record<Triage, string> = {
  feedback: "Feedback",
  bug: "Bug",
  change: "Change request",
  question: "Question",
  fyi: "FYI",
};

const pileFilterLabel: Record<MailPile | "all", string> = {
  all: "All piles",
  urgent: "Urgent",
  general: "General",
  staff: "Staff (skip)",
};

type Thread = {
  id: string;
  emails: Email[];
  subject: string;
};

function threadsOf(emails: Email[]): Thread[] {
  const groups = new Map<string, Email[]>();
  for (const email of emails) {
    const list = groups.get(email.threadId) ?? [];
    list.push(email);
    groups.set(email.threadId, list);
  }
  return [...groups.entries()]
    .map(([id, list]) => {
      const emailsInThread = [...list].sort((a, b) => a.at.localeCompare(b.at));
      const latest = emailsInThread.at(-1);
      return { id, emails: emailsInThread, subject: latest?.subject.replace(/^re:\s*/i, "") ?? "Email" };
    })
    .sort((a, b) => (b.emails.at(-1)?.at ?? "").localeCompare(a.emails.at(-1)?.at ?? ""));
}

export function EmailInbox({
  room,
  canManage,
  onCreate,
  onLink,
  onTriage,
}: {
  room: Snapshot;
  canManage: boolean;
  onCreate: (emailId: string) => void;
  onLink: (emailId: string, taskId: string) => void;
  onTriage: (emailId: string, triage: Triage) => void;
}) {
  const [mailboxId, setMailboxId] = useState("all");
  const [triage, setTriage] = useState("all");
  const [pile, setPile] = useState<MailPile | "all">("all");
  const [link, setLink] = useState("all");
  const [selected, setSelected] = useState<string | null>("heat");
  const [taskId, setTaskId] = useState(room.tasks[0]?.id ?? "");

  const threads = useMemo(() => {
    return threadsOf(room.emails).filter((thread) => {
      if (mailboxId !== "all" && !thread.emails.some((email) => email.mailboxId === mailboxId)) return false;
      if (triage !== "all" && !thread.emails.some((email) => email.triage === triage)) return false;
      if (pile !== "all" && sortThread(thread.emails).pile !== pile) return false;
      const linked = thread.emails.some((email) => email.taskId);
      if (link === "linked" && !linked) return false;
      if (link === "unlinked" && linked) return false;
      return true;
    });
  }, [room.emails, mailboxId, triage, pile, link]);

  const current = threads.find((thread) => thread.id === selected) ?? threads[0] ?? null;
  const latest = current?.emails.at(-1);
  const linkedTask = room.tasks.find((task) => task.id === latest?.taskId);
  const currentSort = current ? sortThread(current.emails) : null;

  return (
    <section aria-label="Project emails" className="min-w-0">
      <h2 className="font-display text-3xl">Emails</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
        Mail to the project alias, the client mailbox, and the team lands in one inbox. A thread that hits two addresses
        stays one conversation. The tenant sorter files heating as Urgent and skips staff @lindenhof.example senders.
      </p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <select
          aria-label="Address"
          value={mailboxId}
          onChange={(event) => setMailboxId(event.target.value)}
          className="h-10 rounded-full border border-line bg-card px-3 text-sm"
        >
          <option value="all">All addresses</option>
          {room.mailboxes.map((mailbox) => (
            <option key={mailbox.id} value={mailbox.id}>
              {mailbox.address}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort pile"
          value={pile}
          onChange={(event) => setPile(event.target.value as MailPile | "all")}
          className="h-10 rounded-full border border-line bg-card px-3 text-sm"
        >
          {(Object.keys(pileFilterLabel) as Array<MailPile | "all">).map((item) => (
            <option key={item} value={item}>
              {pileFilterLabel[item]}
            </option>
          ))}
        </select>
        <select
          aria-label="Triage"
          value={triage}
          onChange={(event) => setTriage(event.target.value)}
          className="h-10 rounded-full border border-line bg-card px-3 text-sm"
        >
          <option value="all">All labels</option>
          {(Object.keys(triageLabel) as Triage[]).map((item) => (
            <option key={item} value={item}>
              {triageLabel[item]}
            </option>
          ))}
        </select>
        <select
          aria-label="Task link"
          value={link}
          onChange={(event) => setLink(event.target.value)}
          className="h-10 rounded-full border border-line bg-card px-3 text-sm"
        >
          <option value="all">Linked and unlinked</option>
          <option value="unlinked">Unlinked</option>
          <option value="linked">Linked to a task</option>
        </select>
      </div>
      <div className="mt-4 grid min-w-0 gap-3 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          {threads.length === 0 ? <p className="text-sm text-muted">No emails match these filters.</p> : null}
          {threads.map((thread) => {
            const open = current?.id === thread.id;
            const addresses = [
              ...new Set(
                thread.emails.map((email) => room.mailboxes.find((mailbox) => mailbox.id === email.mailboxId)?.address ?? ""),
              ),
            ];
            const isLinked = thread.emails.some((email) => email.taskId);
            const sorted = sortThread(thread.emails);
            return (
              <button
                key={thread.id}
                type="button"
                onClick={() => setSelected(thread.id)}
                className={cn("rounded-2xl border px-4 py-3 text-left", open ? "border-ink bg-card" : "border-line bg-paper")}
              >
                <p className="break-words font-medium leading-6">{thread.subject}</p>
                <p className="mt-1 break-words text-xs text-muted">{addresses.join(" · ")}</p>
                <p className="mt-1 text-xs text-copper-deep">
                  {pileLabel(sorted.pile)} · {isLinked ? "On a task" : "Not on a task"}
                </p>
              </button>
            );
          })}
        </div>
        {current && latest ? (
          <article className="min-w-0 rounded-2xl border border-line bg-card p-4">
            <h3 className="break-words font-display text-2xl leading-tight">{current.subject}</h3>
            <p className="mt-2 text-sm text-muted">{latest.hint}</p>
            {currentSort ? (
              <p className="mt-2 text-sm text-copper-deep">
                Sorter: {pileLabel(currentSort.pile)} — {currentSort.reason}
              </p>
            ) : null}
            <div className="mt-4 flex flex-col gap-4">
              {current.emails.map((email) => {
                const mailbox = room.mailboxes.find((item) => item.id === email.mailboxId);
                const sorted = sortTenantMail(email);
                return (
                  <div key={email.id} className="border-t border-line pt-3">
                    <p className="text-sm">
                      {email.from}
                      <span className="text-muted"> → {mailbox?.address}</span>
                    </p>
                    <p className="text-xs text-muted">
                      {formatWhen(email.at)} Berlin · {email.triage ? triageLabel[email.triage] : "No label"} ·{" "}
                      {pileLabel(sorted.pile)}
                    </p>
                    <p className="mt-2 break-words text-sm leading-6">{email.body}</p>
                  </div>
                );
              })}
            </div>
            {linkedTask ? <p className="mt-4 text-sm">Linked to {linkedTask.title}</p> : null}
            {canManage ? (
              <div className="mt-4 flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(triageLabel) as Triage[]).map((item) => (
                    <Button key={item} type="button" size="sm" variant="secondary" onClick={() => onTriage(latest.id, item)}>
                      {triageLabel[item]}
                    </Button>
                  ))}
                </div>
                {linkedTask ? null : (
                  <Button type="button" onClick={() => onCreate(latest.id)}>
                    Create task
                  </Button>
                )}
                <form
                  className="flex flex-col gap-2 sm:flex-row"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!taskId) return;
                    onLink(latest.id, taskId);
                  }}
                >
                  <label className="sr-only" htmlFor={`link-${current.id}`}>
                    Existing task
                  </label>
                  <select
                    id={`link-${current.id}`}
                    value={taskId}
                    onChange={(event) => setTaskId(event.target.value)}
                    className="h-10 min-w-0 flex-1 rounded-full border border-line bg-paper px-3 text-sm"
                  >
                    {room.tasks.map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.title}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" variant="secondary">
                    Link to task
                  </Button>
                </form>
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted">You can read the project inbox. A project manager turns mail into tasks.</p>
            )}
          </article>
        ) : null}
      </div>
    </section>
  );
}
