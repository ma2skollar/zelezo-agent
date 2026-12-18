import { canManage } from "@/lib/domain/access";
import { agentName } from "@/lib/domain/lookup";
import type { Person, PullStatus, RoomState } from "@/lib/domain/types";

const pullLabel: Record<PullStatus, string> = {
  draft: "Draft",
  open: "Open",
  merged: "Merged",
};

export function PullList({ room, person }: { room: RoomState; person: Person | undefined }) {
  const pulls = canManage(person) ? room.pullRequests : room.pullRequests.filter((pull) => pull.authorId === person?.id);

  return (
    <section aria-label="Pull requests" className="min-w-0">
      <h2 className="font-display text-3xl">Pull requests</h2>
      <p className="mt-1 text-sm text-muted">
        {canManage(person) ? "Every pull request on the Lindenhof work." : "Your pull requests, tied to your tasks and Grok Build runs."}
      </p>
      <div className="mt-4 flex flex-col gap-3">
        {pulls.length === 0 ? <p className="text-sm text-muted">No pull requests for this seat.</p> : null}
        {pulls.map((pull) => {
          const task = room.tasks.find((item) => item.id === pull.taskId);
          return (
            <article key={pull.id} className="rounded-2xl border border-line bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="break-words font-medium">{pull.title}</h3>
                <p className="shrink-0 text-xs text-sage">{pullLabel[pull.status]}</p>
              </div>
              <p className="mt-2 text-sm text-muted">
                {room.people.find((member) => member.id === pull.authorId)?.name} · {task?.title ?? "Task"} · {agentName(room.agents, pull.agentId)}
              </p>
              <a href={pull.url} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-copper-deep">
                Open pulls
              </a>
            </article>
          );
        })}
      </div>
    </section>
  );
}
