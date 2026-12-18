"use client";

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
}: {
  room: Snapshot;
  seat: string | null;
  seated: Person | undefined;
  canAct: boolean;
  onClaim: (cursorAgentId: string, ownerId: string | null) => void;
}) {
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
        Agents pulled from Cursor (<span className="font-mono text-xs">bc-…</span>). Add your API key in the banner at
        the top of the page.
      </p>

      <div className="mt-3 rounded-2xl border border-line bg-paper px-4 py-3">
        {!seat ? (
          <p className="text-sm text-muted">Pick a seat to connect a Cursor API key and see your agents here.</p>
        ) : connected ? (
          <p className="text-sm">
            {seated?.name}’s key is connected. Your agents appear under <span className="font-medium">My agents</span>.
          </p>
        ) : (
          <p className="text-sm text-muted">
            No key for {seated?.name} yet. Use <span className="font-medium">Add API key</span> in the banner above.
          </p>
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
        empty="No agents for this seat yet. Add your Cursor key above, or wait for a sync."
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
