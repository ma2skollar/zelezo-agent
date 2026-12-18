"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { agentRoster, type AgentId } from "@/types";

export function AgentChat({ projectName }: { projectName: string }) {
  const [agentId, setAgentId] = useState<AgentId>("plan");
  const agent = agentRoster.find((item) => item.id === agentId) ?? agentRoster[0];

  return (
    <div className="flex h-full min-h-[28rem] flex-col gap-3">
      <div className="flex gap-1 rounded-full bg-paper p-1" role="tablist" aria-label="Agents">
        {agentRoster.map((item) => {
          const selected = item.id === agentId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setAgentId(item.id)}
              className={cn(
                "h-8 flex-1 rounded-full text-xs font-medium",
                selected ? "bg-card text-ink shadow-sm" : "text-muted",
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <p className="px-1 text-sm text-muted">{agent.promise}</p>
      <ChatThread key={agent.id} agentId={agent.id} projectName={projectName} suggestions={agent.suggestions} />
    </div>
  );
}

function ChatThread({
  agentId,
  projectName,
  suggestions,
}: {
  agentId: AgentId;
  projectName: string;
  suggestions: string[];
}) {
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: `/api/agents/${agentId}`,
        body: { projectName },
      }),
    [agentId, projectName],
  );
  const { messages, sendMessage, status, stop, error } = useChat({ transport });
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";

  function submit(text: string) {
    const next = text.trim();
    if (!next || busy) return;
    sendMessage({ text: next });
    setInput("");
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex min-h-40 flex-1 flex-col gap-3 overflow-y-auto pr-1" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted">Start with one of these, or write your own.</p>
            {suggestions.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => submit(suggestion)}
                className="rounded-2xl border border-line bg-card px-3 py-2 text-left text-sm hover:border-copper"
              >
                {suggestion}
              </button>
            ))}
          </div>
        ) : (
          messages.map((message) => <MessageView key={message.id} message={message} />)
        )}
        {busy ? <p className="text-xs text-muted">{status === "submitted" ? "Sending…" : "Writing…"}</p> : null}
        {error ? (
          <p className="rounded-2xl border border-line bg-paper px-3 py-2 text-sm leading-6 text-ink" role="alert">
            {readableError(error)}
          </p>
        ) : null}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          submit(input);
        }}
      >
        <label className="sr-only" htmlFor={`chat-${agentId}`}>
          Message the {agentId} agent
        </label>
        <input
          id={`chat-${agentId}`}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={`Message ${agentId}`}
          disabled={busy}
          className="h-10 min-w-0 flex-1 rounded-full border border-line bg-card px-4 text-sm outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-copper disabled:opacity-60"
        />
        {busy ? (
          <Button variant="secondary" onClick={() => stop()}>
            Stop
          </Button>
        ) : (
          <Button type="submit" disabled={!input.trim()}>
            Send
          </Button>
        )}
      </form>
    </div>
  );
}

function readableError(error: Error) {
  try {
    const parsed = JSON.parse(error.message) as { error?: unknown };
    if (typeof parsed.error === "string" && parsed.error.trim()) return parsed.error;
  } catch {
    // The SDK sometimes puts a plain sentence in the error, and sometimes the response body.
  }
  return error.message;
}

function MessageView({ message }: { message: UIMessage }) {
  const mine = message.role === "user";
  return (
    <article className={cn("rounded-2xl px-3 py-2 text-sm", mine ? "bg-ink text-card" : "border border-line bg-card")}>
      <p className={cn("mb-1 text-[11px] uppercase tracking-wide", mine ? "text-card/70" : "text-muted")}>
        {mine ? "You" : "Agent"}
      </p>
      <div className="flex flex-col gap-2 whitespace-pre-wrap leading-6">
        {message.parts.map((part, index) => {
          if (part.type === "text") {
            return <p key={`${message.id}-${index}`}>{part.text}</p>;
          }
          if (part.type.startsWith("tool-")) {
            return (
              <p key={`${message.id}-${index}`} className="text-xs opacity-80">
                Recorded {part.type.slice("tool-".length)}
              </p>
            );
          }
          return null;
        })}
      </div>
    </article>
  );
}
