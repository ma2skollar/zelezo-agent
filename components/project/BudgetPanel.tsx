"use client";

import { formatTokens, formatWhen } from "@/lib/domain/format";
import { personName } from "@/lib/domain/lookup";
import type { CursorAccountBudget, Person, Snapshot } from "@/lib/domain/types";

function accountLabel(room: Snapshot, account: CursorAccountBudget): string {
  if (!account.personId) return "Shared team key";
  return personName(room.people, account.personId);
}

function AccountCard({ room, account }: { room: Snapshot; account: CursorAccountBudget }) {
  return (
    <article className="rounded-3xl border border-line bg-card p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium">{accountLabel(room, account)}</h3>
        <p className="font-mono text-sm">{formatTokens(account.totalTokens)}</p>
      </div>
      <p className="mt-1 text-sm text-muted">
        {account.agentCount === 0
          ? "No cloud agents on this Cursor account yet."
          : `${account.agentCount} cloud agent${account.agentCount === 1 ? "" : "s"} on this Cursor account.`}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div>
          <dt className="text-muted">Input</dt>
          <dd className="font-mono">{formatTokens(account.inputTokens)}</dd>
        </div>
        <div>
          <dt className="text-muted">Output</dt>
          <dd className="font-mono">{formatTokens(account.outputTokens)}</dd>
        </div>
        <div>
          <dt className="text-muted">Cache write</dt>
          <dd className="font-mono">{formatTokens(account.cacheWriteTokens)}</dd>
        </div>
        <div>
          <dt className="text-muted">Cache read</dt>
          <dd className="font-mono">{formatTokens(account.cacheReadTokens)}</dd>
        </div>
      </dl>
      {account.error ? (
        <p role="alert" className="mt-3 text-sm text-copper">
          {account.error}
        </p>
      ) : null}
    </article>
  );
}

export function BudgetPanel({ room, person }: { room: Snapshot; person: Person | undefined }) {
  const manage = person?.role === "admin" || person?.role === "pm";
  const accounts = room.cursorUsage.accounts;
  const total = accounts.reduce((sum, account) => sum + account.totalTokens, 0);

  return (
    <section aria-label="Budget" className="min-w-0">
      <h2 className="font-display text-3xl">Budget</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
        Token use pulled from each connected Cursor account. The room sums <span className="font-mono text-xs">GET /v1/agents/…/usage</span> for
        that account’s current cloud agents. Archived agents are not included.
      </p>
      {!room.cursorSync.configured ? (
        <p className="mt-4 text-sm text-muted">Connect a Cursor API key under Agents to pull this account’s usage.</p>
      ) : null}
      {room.cursorSync.configured && accounts.length === 0 ? (
        <p className="mt-4 text-sm text-muted">Usage has not synced yet.</p>
      ) : null}
      {room.cursorUsage.lastSyncedAt ? (
        <p className="mt-2 font-mono text-xs text-muted">Last usage sync {formatWhen(room.cursorUsage.lastSyncedAt)}</p>
      ) : null}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {manage && accounts.length > 1 ? (
          <article className="rounded-3xl border border-line bg-card p-4">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-medium">All connected accounts</h3>
              <p className="font-mono text-sm">{formatTokens(total)}</p>
            </div>
            <p className="mt-1 text-sm text-muted">Sum of the accounts below. Each account is that person’s Cursor key.</p>
          </article>
        ) : null}
        {accounts.map((account) => (
          <AccountCard key={account.personId ?? "shared"} room={room} account={account} />
        ))}
      </div>
    </section>
  );
}
