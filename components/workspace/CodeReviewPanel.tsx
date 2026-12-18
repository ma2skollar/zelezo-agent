import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { DiffLine, ReviewNote } from "@/types";

export function CodeReviewPanel({
  filePath,
  diff,
  notes,
}: {
  filePath: string;
  diff: DiffLine[];
  notes: ReviewNote[];
}) {
  if (diff.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line px-4 py-10 text-center">
        <p className="font-medium">No diff in this room yet.</p>
        <p className="mt-2 text-sm text-muted">
          Ask the build agent for a change. The review agent’s notes will sit beside it.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-xs uppercase tracking-wide text-muted">Proposed change</p>
        <p className="mt-1 font-mono text-sm">{filePath}</p>
      </div>
      <Card className="min-w-0 overflow-hidden">
        <pre className="overflow-x-auto whitespace-pre-wrap break-words p-3 font-mono text-xs leading-6">
          {diff.map((line, index) => (
            <div
              key={`${line.kind}-${index}`}
              className={cn(
                "px-2",
                line.kind === "add" && "bg-sage/10 text-sage",
                line.kind === "del" && "bg-copper/10 text-copper-deep line-through",
              )}
            >
              <span className="mr-3 inline-block w-3 text-muted" aria-hidden>
                {line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}
              </span>
              {line.text}
            </div>
          ))}
        </pre>
      </Card>
      <ul className="flex flex-col gap-2">
        {notes.map((note) => (
          <li key={note.id}>
            <Card className="min-w-0 p-3 break-words">
              <p className="text-xs uppercase tracking-wide text-muted">
                {note.author} · {note.severity === "change" ? "Change requested" : "Note"}
              </p>
              <p className="mt-1 text-sm leading-6">{note.body}</p>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
