"use client";

import { describeEvent } from "@/lib/domain/describe";
import { isLaunchFailure } from "@/lib/domain/dispatch";
import { formatWhen } from "@/lib/domain/format";
import type { Snapshot } from "@/lib/domain/types";
import { cn } from "@/lib/utils";

export function ActivityFeed({ room }: { room: Snapshot }) {
  const events = [...room.events].reverse().slice(0, 12);
  return (
    <section aria-label="Activity" className="min-w-0">
      <h2 className="font-display text-3xl">Activity</h2>
      <p className="mt-1 text-sm text-muted">Live room events only — assigns, answers, sessions, and mail links.</p>
      {events.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Nothing yet. Activity appears when the team steers the board.</p>
      ) : (
        <ol className="mt-3 flex flex-col gap-2">
          {events.map((event) => {
            const failed = event.type === "agent_update" && isLaunchFailure(event.body);
            return (
              <li
                key={event.id}
                className={cn("min-w-0 rounded-2xl border bg-card px-4 py-3", failed ? "border-copper" : "border-line")}
              >
                <p role={failed ? "alert" : undefined} className={cn("break-words text-sm leading-6", failed && "text-copper-deep")}>
                  {describeEvent(event, room)}
                </p>
                <p className="mt-1 font-mono text-xs text-muted">
                  <time dateTime={event.at}>{formatWhen(event.at)} Berlin</time>
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
