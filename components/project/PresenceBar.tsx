"use client";

import { roleLabel } from "@/lib/domain/catalog";
import type { Person, Presence } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

export function PresenceBar({
  people,
  presence,
  seat,
}: {
  people: Person[];
  presence: Presence[];
  seat: string | null;
}) {
  const online = presence.filter((person) => person.online).length;

  return (
    <div className="flex items-center gap-2 overflow-x-auto">
      <p className="mr-1 shrink-0 text-sm text-muted">{online} online</p>
      {people.map((person) => {
        const here = presence.find((item) => item.personId === person.id)?.online ?? false;
        const mine = seat === person.id;
        return (
          <span
            key={person.id}
            aria-current={mine ? "true" : undefined}
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-2 rounded-full border px-3 text-sm",
              mine ? "border-ink bg-ink text-card" : "border-line bg-card text-ink",
            )}
          >
            <span className={cn("size-2 rounded-full", here ? "bg-sage" : "bg-line")} aria-hidden />
            {person.name}
            <span className={cn("text-xs", mine ? "opacity-80" : "text-muted")}>{roleLabel(person.role)}</span>
            {mine ? <span className="text-xs opacity-80">You</span> : null}
          </span>
        );
      })}
    </div>
  );
}
