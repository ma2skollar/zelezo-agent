"use client";

import { Columns3, GitPullRequest, MessagesSquare } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const panels = [
  { id: "plan", label: "Plan", icon: Columns3 },
  { id: "chat", label: "Agents", icon: MessagesSquare },
  { id: "review", label: "Review", icon: GitPullRequest },
] as const;

type PanelId = (typeof panels)[number]["id"];

export function WorkspacePanels({
  plan,
  chat,
  review,
}: {
  plan: ReactNode;
  chat: ReactNode;
  review: ReactNode;
}) {
  const [active, setActive] = useState<PanelId>("plan");
  const content: Record<PanelId, ReactNode> = { plan, chat, review };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-1 border-b border-line px-3 py-2 lg:hidden" role="tablist" aria-label="Workspace">
        {panels.map((panel) => {
          const Icon = panel.icon;
          const selected = active === panel.id;
          return (
            <button
              key={panel.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActive(panel.id)}
              className={cn(
                "inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-full text-sm",
                selected ? "bg-ink text-card" : "text-muted",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {panel.label}
            </button>
          );
        })}
      </div>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,0.95fr)]">
        {panels.map((panel) => {
          const Icon = panel.icon;
          return (
            <section
              key={panel.id}
              aria-label={panel.label}
              className={cn(
                "min-h-0 min-w-0 flex-col border-line lg:border-r lg:last:border-r-0",
                active === panel.id ? "flex" : "hidden lg:flex",
              )}
            >
              <header className="hidden items-center gap-2 border-b border-line px-4 py-3 text-sm font-medium lg:flex">
                <Icon className="size-4 text-copper" aria-hidden />
                {panel.label}
              </header>
              <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4">{content[panel.id]}</div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
