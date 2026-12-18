"use client";

import Link from "next/link";
import { formatTokens, formatUsd, formatUsdFromCents, formatWhen } from "@/lib/domain/format";
import { personName } from "@/lib/domain/lookup";
import type { CursorAccountBudget, Person, Snapshot } from "@/lib/domain/types";

function accountLabel(room: Snapshot, account: CursorAccountBudget): string {
  if (!account.personId) return "Shared team key";
  return personName(room.people, account.personId);
}

function spentCents(account: CursorAccountBudget): number | null {
  return account.overallSpendCents ?? account.spendCents ?? account.chargedCents;
}

function agentSentence(account: CursorAccountBudget): string {
  if (account.agentCount === 0) return "No cloud agents on this Cursor account yet.";
  const current = Math.max(0, account.agentCount - account.archivedAgentCount);
  const parts: string[] = [];
  if (current > 0) parts.push(`${current} current`);
  if (account.archivedAgentCount > 0) parts.push(`${account.archivedAgentCount} archived`);
  const noun = account.agentCount === 1 ? "cloud agent" : "cloud agents";
  return `${parts.join(" and ")} ${noun}.`;
}

function limitLine(account: CursorAccountBudget): string | null {
  if (account.limitDollars == null || account.spendCents == null) return null;
  const left = account.limitDollars - account.spendCents / 100;
  if (left >= 0) return `${formatUsd(left)} left of the ${formatUsd(account.limitDollars)} on-demand limit`;
  return `${formatUsd(-left)} over the ${formatUsd(account.limitDollars)} on-demand limit`;
}

function AccountCard({ room, account }: { room: Snapshot; account: CursorAccountBudget }) {
  const spent = spentCents(account);
  const limit = limitLine(account);
  const used =
    account.limitDollars != null && account.limitDollars > 0 && account.spendCents != null
      ? Math.min(100, Math.max(0, (account.spendCents / 100 / account.limitDollars) * 100))
      : null;
  const showOnDemand =
    account.spendCents != null && account.overallSpendCents != null && Math.abs(account.overallSpendCents - account.spendCents) >= 1;
  const showCharged =
    account.chargedCents != null && (account.overallSpendCents != null || account.spendCents != null);

  return (
    <article className="rounded-3xl border border-line bg-card p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium">{accountLabel(room, account)}</h3>
        <p className="font-mono text-sm">{spent != null ? formatUsdFromCents(spent) : formatTokens(account.totalTokens)}</p>
      </div>
      {spent != null && account.overallSpendCents != null ? <p className="mt-1 text-sm text-muted">This billing cycle, in US dollars.</p> : null}
      {spent != null && account.overallSpendCents == null && account.chargedCents != null ? (
        <p className="mt-1 text-sm text-muted">Charged on this account’s cloud agents, in US dollars.</p>
      ) : null}
      {limit ? <p className="mt-1 text-sm">{limit}</p> : null}
      {account.limitDollars == null && account.spendCents != null ? (
        <p className="mt-1 text-sm text-muted">No spending limit is set on this Cursor account.</p>
      ) : null}
      {used != null ? (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="h-full bg-copper" style={{ width: `${used}%` }} />
        </div>
      ) : null}
      {showOnDemand && account.spendCents != null ? (
        <p className="mt-3 text-sm text-muted">On-demand {formatUsdFromCents(account.spendCents)}</p>
      ) : null}
      {showCharged && account.chargedCents != null ? (
        <p className="mt-1 text-sm text-muted">Cloud agents, including archived: {formatUsdFromCents(account.chargedCents)}</p>
      ) : null}
      <p className="mt-1 text-sm text-muted">{agentSentence(account)}</p>
      {account.moneyNote ? <p className="mt-2 text-sm text-muted">{account.moneyNote}</p> : null}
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
  const money = accounts.map(spentCents).filter((value): value is number => value != null);
  const totalCents = money.length > 0 ? money.reduce((sum, value) => sum + value, 0) : null;
  const totalTokens = accounts.reduce((sum, account) => sum + account.totalTokens, 0);

  return (
    <section aria-label="Budget" className="min-w-0">
      <h2 className="font-display text-3xl">Budget</h2>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
        Spend and limits from each connected Cursor account, in US dollars. Cloud-agent charges include archived agents. Cursor bills in
        dollars and does not return euro amounts.
      </p>
      {!room.cursorSync.configured ? (
        <p className="mt-4 text-sm text-muted">
          <Link href="/account" className="text-copper-deep underline">
            Add a Cursor API key on Account
          </Link>{" "}
          to pull this account’s spend and limit.
        </p>
      ) : null}
      {room.cursorSync.configured && accounts.length === 0 ? (
        <p className="mt-4 text-sm text-muted">Spend has not synced yet.</p>
      ) : null}
      {room.cursorUsage.lastSyncedAt ? (
        <p className="mt-2 font-mono text-xs text-muted">Last usage sync {formatWhen(room.cursorUsage.lastSyncedAt)}</p>
      ) : null}
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {manage && accounts.length > 1 ? (
          <article className="rounded-3xl border border-line bg-card p-4">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-medium">All connected accounts</h3>
              <p className="font-mono text-sm">{totalCents != null ? formatUsdFromCents(totalCents) : formatTokens(totalTokens)}</p>
            </div>
            <p className="mt-1 text-sm text-muted">Sum of the accounts below. Each limit stays on that person’s Cursor account.</p>
          </article>
        ) : null}
        {accounts.map((account) => (
          <AccountCard key={account.personId ?? "shared"} room={room} account={account} />
        ))}
      </div>
    </section>
  );
}
