"use client";

import { roleLabel } from "@/lib/domain/catalog";
import type { Person, Presence } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

export function PresenceBar({
  people,
  presence,
  seat,
  onSit,
}: {
  people: Person[];
  presence: Presence[];
  seat: string | null;
  onSit: (personId: string) => void;
}) {
  const online = presence.filter((person) => person.online).length;

  return (
    <div className="flex items-center gap-2 overflow-x-auto">
      <p className="mr-1 shrink-0 text-sm text-muted">{online} online</p>
      {people.map((person) => {
        const here = presence.find((item) => item.personId === person.id)?.online ?? false;
        const mine = seat === person.id;
        return (
          <button
            key={person.id}
            type="button"
            aria-pressed={mine}
            aria-label={mine ? `${person.name}, this laptop` : `${person.name}, ${roleLabel(person.role)}`}
            onClick={() => onSit(person.id)}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-3 text-sm",
              mine ? "border-ink bg-ink text-card" : "border-line bg-card text-ink",
            )}
          >
            <span className={cn("size-2 rounded-full", here ? "bg-sage" : "bg-line")} aria-hidden />
            {person.name}
            <span className={cn("text-xs", mine ? "opacity-80" : "text-muted")}>{roleLabel(person.role)}</span>
            {mine ? <span className="text-xs opacity-80">You</span> : null}
          </button>
        );
      })}
    </div>
  );
}
