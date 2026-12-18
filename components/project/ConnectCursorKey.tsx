"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Person } from "@/lib/domain/types";

export function ConnectCursorKey({
  person,
  connected,
  canAct,
  onConnect,
  onDisconnect,
  embedded = false,
}: {
  person: Person;
  connected: boolean;
  canAct: boolean;
  onConnect: (apiKey: string) => void;
  onDisconnect: () => void;
  embedded?: boolean;
}) {
  const [apiKey, setApiKey] = useState("");
  const [open, setOpen] = useState(!connected);

  const shell = embedded
    ? "rounded-3xl border border-line bg-card p-5"
    : "border-b border-line bg-card px-4 py-3 sm:px-6";
  const inner = embedded ? "flex flex-col gap-3" : "mx-auto flex w-full max-w-7xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between";

  if (connected) {
    return (
      <div className={shell}>
        <div className={inner}>
          <p className="text-sm leading-6">
            <span className="font-medium">{person.name}</span> — Cursor / Grok Build key connected. Your live agents
            sync into the room.
          </p>
          <Button type="button" size="sm" variant="secondary" disabled={!canAct} onClick={onDisconnect}>
            Disconnect key
          </Button>
        </div>
      </div>
    );
  }

  if (!open) {
    return (
      <div className={shell}>
        <div className={inner}>
          <p className="text-sm leading-6 text-muted">
            Add your Cursor API key to show {person.name}’s Grok Build agents in this project.
          </p>
          <Button type="button" size="sm" onClick={() => setOpen(true)}>
            Add API key
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? shell : "border-b border-copper/40 bg-card px-4 py-4 sm:px-6"}>
      <form
        className={embedded ? "flex flex-col gap-3" : "mx-auto flex w-full max-w-7xl flex-col gap-3"}
        onSubmit={(event) => {
          event.preventDefault();
          const next = apiKey.trim();
          if (!next || !canAct) return;
          onConnect(next);
          setApiKey("");
          setOpen(false);
        }}
      >
        <div>
          <h2 className="font-display text-2xl">Add your Cursor API key</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted">
            Sitting as {person.name}. Paste the API key from the Cursor account where you start Grok Build agents
            (Dashboard → API Keys). The key is sent only to this room’s server and is never shown to teammates.
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          <label className="sr-only" htmlFor="developer-cursor-api-key">
            Cursor API key
          </label>
          <input
            id="developer-cursor-api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            maxLength={200}
            placeholder="Cursor API key"
            onChange={(event) => setApiKey(event.target.value)}
            className="h-11 min-w-0 w-full rounded-full border border-line bg-paper px-4 text-sm sm:max-w-md"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!canAct || apiKey.trim().length < 8}>
              Save key
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Not now
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
