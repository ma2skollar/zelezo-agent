"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/domain/catalog";
import { personName } from "@/lib/domain/lookup";
import type { LiveCursorAgent, Person, Snapshot } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

function runLabel(agent: LiveCursorAgent): string {
  if (agent.runStatus === "RUNNING" || agent.runStatus === "CREATING" || agent.runStatus === "WAITING_FOR_BACKGROUND_WORK") {
    return agent.runStatus === "WAITING_FOR_BACKGROUND_WORK" ? "Waiting" : "Running";
  }
  if (agent.status === "ACTIVE") return "Active";
  if (agent.status === "IDLE") return "Idle";
  return agent.status;
}

function runTone(agent: LiveCursorAgent): string {
  const busy =
    agent.runStatus === "RUNNING" ||
    agent.runStatus === "CREATING" ||
    agent.runStatus === "WAITING_FOR_BACKGROUND_WORK" ||
    agent.status === "ACTIVE";
  if (busy) return "text-sage";
  if (agent.runStatus === "ERROR") return "text-copper-deep";
  return "text-muted";
}

export function LiveCursorAgents({
  room,
  seat,
  seated,
  canAct,
  onClaim,
  onConnect,
  onDisconnect,
}: {
  room: Snapshot;
  seat: string | null;
  seated: Person | undefined;
  canAct: boolean;
  onClaim: (cursorAgentId: string, ownerId: string | null) => void;
  onConnect: (apiKey: string) => void;
  onDisconnect: () => void;
}) {
  const [apiKey, setApiKey] = useState("");
  const connected = Boolean(seat && room.cursorSync.connectedPersonIds.includes(seat));
  const mine = room.liveAgents.filter((agent) => agent.ownerId === seat);
  const unclaimed = room.liveAgents.filter((agent) => !agent.ownerId);
  const others = room.liveAgents.filter((agent) => agent.ownerId && agent.ownerId !== seat);
  const showAll = seated?.role === "pm" || seated?.role === "admin";
  const connectedNames = room.cursorSync.connectedPersonIds
    .map((id) => personName(room.people, id))
    .join(", ");

  return (
    <section aria-label="Live Grok Build agents" className="min-w-0">
      <h2 className="font-display text-3xl">Live from Cursor</h2>
      <p className="mt-1 text-sm text-muted">
        Sara and Tom each connect <span className="font-medium">their own</span> Cursor API key. The room polls every
        account and merges agents (identified by <span className="font-mono text-xs">bc-…</span>). Keys stay on the
        server and are never broadcast.
      </p>

      <div className="mt-3 rounded-2xl border border-line bg-paper px-4 py-3">
        {!seat ? (
          <p className="text-sm text-muted">Pick a seat to connect your Grok Build / Cursor API key.</p>
        ) : connected ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              {seated?.name}’s Cursor key is connected. Your agents appear under <span className="font-medium">My agents</span>.
            </p>
            <Button type="button" size="sm" variant="secondary" disabled={!canAct} onClick={onDisconnect}>
              Disconnect my key
            </Button>
          </div>
        ) : (
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const next = apiKey.trim();
              if (!next || !canAct) return;
              onConnect(next);
              setApiKey("");
            }}
          >
            <label className="text-sm font-medium" htmlFor="cursor-api-key">
              Connect {seated?.name ?? "this seat"}’s Cursor API key
            </label>
            <p className="text-xs text-muted">
              Cursor Dashboard → API Keys. Use the key from the account where this developer starts Grok Build agents.
            </p>
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
              <input
                id="cursor-api-key"
                type="password"
                autoComplete="off"
                value={apiKey}
                maxLength={200}
                placeholder="Cursor API key"
                onChange={(event) => setApiKey(event.target.value)}
                className="h-10 min-w-0 flex-1 rounded-full border border-line bg-card px-4 text-sm"
              />
              <Button type="submit" size="sm" disabled={!canAct || apiKey.trim().length < 8}>
                Connect
              </Button>
            </div>
          </form>
        )}
        {room.cursorSync.connectedPersonIds.length > 0 ? (
          <p className="mt-2 text-xs text-muted">Keys connected for: {connectedNames}</p>
        ) : (
          <p className="mt-2 text-xs text-muted">No developer keys connected yet. Optional shared team key: CLOUD_AGENTS_API_KEY.</p>
        )}
      </div>

      {room.cursorSync.lastError ? (
        <p role="alert" className="mt-3 text-sm text-copper-deep">
          Cursor sync: {room.cursorSync.lastError}
        </p>
      ) : null}
      {room.cursorSync.lastSyncedAt ? (
        <p className="mt-2 font-mono text-xs text-muted">Last sync {new Date(room.cursorSync.lastSyncedAt).toLocaleTimeString()}</p>
      ) : null}

      <AgentGroup
        title={seat ? "My agents" : "Claimed agents"}
        empty="No agents for this seat yet. Connect your Cursor key, or wait for a sync."
        agents={mine}
        room={room}
        seated={seated}
        canAct={canAct}
        onClaim={onClaim}
      />
      <AgentGroup
        title="Unclaimed (shared key)"
        empty="No unclaimed agents from a shared team key."
        agents={unclaimed}
        room={room}
        seated={seated}
        canAct={canAct}
        onClaim={onClaim}
      />
      {showAll || others.length > 0 ? (
        <AgentGroup
          title="Other developers"
          empty="Other teammates have not connected keys or claimed agents yet."
          agents={others}
          room={room}
          seated={seated}
          canAct={canAct}
          onClaim={onClaim}
        />
      ) : null}
    </section>
  );
}

function AgentGroup({
  title,
  empty,
  agents,
  room,
  seated,
  canAct,
  onClaim,
}: {
  title: string;
  empty: string;
  agents: LiveCursorAgent[];
  room: Snapshot;
  seated: Person | undefined;
  canAct: boolean;
  onClaim: (cursorAgentId: string, ownerId: string | null) => void;
}) {
  return (
    <div className="mt-4">
      <h3 className="text-sm font-medium">{title}</h3>
      <div className="mt-2 flex flex-col gap-3">
        {agents.length === 0 ? <p className="text-sm text-muted">{empty}</p> : null}
        {agents.map((agent) => {
          const owner = personName(room.people, agent.ownerId);
          const canClaimSelf = Boolean(canAct && seated && (seated.role === "developer" || seated.role === "pm" || seated.role === "admin"));
          const canAssignOthers = seated?.role === "pm" || seated?.role === "admin";
          return (
            <article key={agent.id} className="min-w-0 rounded-2xl border border-line bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="break-words font-medium">{agent.name}</h4>
                  <p className="mt-1 font-mono text-xs text-muted">{agent.id}</p>
                </div>
                <p className={cn("shrink-0 text-xs font-medium", runTone(agent))}>{runLabel(agent)}</p>
              </div>
              <p className="mt-2 text-sm text-muted">
                Owner: {agent.ownerId ? owner : "Unclaimed"}
                {agent.ownerId
                  ? ` · ${roleLabel(room.people.find((person) => person.id === agent.ownerId)?.role ?? "developer")}`
                  : null}
              </p>
              {agent.runStatus ? (
                <p className="mt-1 text-sm">
                  Latest run <span className="font-mono text-xs">{agent.latestRunId}</span> · {agent.runStatus}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={agent.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center rounded-full border border-line px-3 text-xs font-medium text-copper-deep"
                >
                  Open in Grok Build
                </a>
                {canClaimSelf && !agent.ownerId && seated ? (
                  <Button type="button" size="sm" variant="secondary" onClick={() => onClaim(agent.id, seated.id)}>
                    Claim for me
                  </Button>
                ) : null}
                {canAssignOthers && !agent.ownerId
                  ? room.people.map((person) => (
                      <Button key={person.id} type="button" size="sm" variant="secondary" onClick={() => onClaim(agent.id, person.id)}>
                        Assign to {person.name}
                      </Button>
                    ))
                  : null}
                {canAct && agent.ownerId && (seated?.id === agent.ownerId || canAssignOthers) ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => onClaim(agent.id, null)}>
                    Unclaim
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
