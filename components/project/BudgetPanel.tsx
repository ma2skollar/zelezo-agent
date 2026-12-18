"use client";

import { canManage } from "@/lib/domain/lookup";
import { formatTokens } from "@/lib/domain/format";
import type { Person, Snapshot } from "@/lib/domain/types";

function spendFor(room: Snapshot, personId: string): number {
  return room.tokenSpend[personId] ?? 0;
}

function Meter({ label, spent, limit }: { label: string; spent: number; limit: number }) {
  const ratio = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
  const over = limit > 0 && spent > limit;
  return (
    <article className="rounded-2xl border border-line bg-card p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium">{label}</h3>
        <p className={over ? "text-sm text-copper-deep" : "text-sm text-muted"}>
          {spent === 0 && !over ? "No usage yet" : over ? "Over limit" : `${formatTokens(Math.max(0, limit - spent))} left`}
        </p>
      </div>
      <p className="mt-1 font-mono text-xs text-muted">
        {formatTokens(spent)} / {formatTokens(limit)} tokens
      </p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-paper" aria-hidden>
        <div className={over ? "h-full bg-copper" : "h-full bg-sage"} style={{ width: `${ratio}%` }} />
      </div>
    </article>
  );
}

export function BudgetPanel({ room, person }: { room: Snapshot; person: Person | undefined }) {
  const projectSpent = Object.values(room.tokenSpend).reduce((sum, value) => sum + value, 0);
  const rows = canManage(person)
    ? room.people.filter((member) => member.tokenLimit > 0)
    : room.people.filter((member) => member.id === person?.id);

  return (
    <section aria-label="Budget" className="min-w-0">
      <h2 className="font-display text-3xl">Budget</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        Token spend comes from Grok Build agent usage (synced from Cursor) plus proxy, in-app, and ingest turns. Nothing is
        seeded.
      </p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {canManage(person) ? <Meter label={room.project.client} spent={projectSpent} limit={room.project.tokenLimit} /> : null}
        {rows.map((member) => (
          <Meter key={member.id} label={member.name} spent={spendFor(room, member.id)} limit={member.tokenLimit} />
        ))}
      </div>
    </section>
  );
}
