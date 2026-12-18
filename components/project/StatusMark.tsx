import type { WorkSignal } from "@/lib/domain/work";
import { cn } from "@/lib/utils";

const label: Record<WorkSignal, string> = {
  working: "Agent working",
  waiting: "Waiting for feedback",
  finished: "Finished",
  error: "Agent error",
  idle: "No agent running",
};

export function StatusMark({ signal }: { signal: WorkSignal }) {
  return (
    <span
      role="img"
      aria-label={label[signal]}
      title={label[signal]}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-full text-sm font-semibold",
        signal === "working" && "text-sage",
        signal === "waiting" && "bg-copper/15 text-copper",
        signal === "finished" && "bg-sage/15 text-sage",
        signal === "error" && "bg-copper/20 text-copper",
        signal === "idle" && "text-muted",
      )}
    >
      {signal === "working" ? (
        <span className="work-dots" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      ) : null}
      {signal === "waiting" || signal === "error" ? "!" : null}
      {signal === "finished" ? "✓" : null}
      {signal === "idle" ? <span className="size-2 rounded-full border border-current" aria-hidden /> : null}
    </span>
  );
}
