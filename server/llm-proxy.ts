import { providerById, type ProviderId } from "../lib/domain/providers.ts";

export type ChatMessage = {
  role: string;
  content: unknown;
};

export type CapturedTool = {
  toolName: string;
  toolCallId: string;
  toolArgs: unknown;
  toolResult: unknown;
  content: string;
};

export type ForwardResult = {
  status: number;
  json: unknown;
  assistantText: string;
  inputTokens: number | null;
  outputTokens: number | null;
  toolTurns: CapturedTool[];
  stream: ReadableStream<Uint8Array> | null;
  finished: Promise<{ assistantText: string; inputTokens: number | null; outputTokens: number | null; toolTurns: CapturedTool[] }>;
};

type Upstream = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
  body?: ReadableStream<Uint8Array> | null;
};

type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Upstream>;

function textContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function messageText(message: ChatMessage): string {
  return textContent(message.content);
}

export function taskTag(messages: ChatMessage[]): string | null {
  for (const message of [...messages].reverse()) {
    const match = messageText(message).match(/\[task:([A-Za-z0-9_-]+)\]/);
    if (match?.[1]) return match[1];
  }
  return null;
}

export function splitModel(model: string): { provider: ProviderId | null; model: string } {
  const index = model.indexOf(":");
  if (index === -1) return { provider: null, model };
  const provider = providerById(model.slice(0, index));
  if (!provider) return { provider: null, model };
  return { provider: provider.id, model: model.slice(index + 1) };
}

export function turnsFromMessages(messages: ChatMessage[]): CapturedTool[] {
  const calls = new Map<string, CapturedTool>();
  const ordered: CapturedTool[] = [];
  for (const message of messages) {
    const record = message as ChatMessage & { tool_calls?: unknown; tool_call_id?: unknown };
    if (Array.isArray(record.tool_calls)) {
      for (const call of record.tool_calls) {
        if (!call || typeof call !== "object") continue;
        const item = call as { id?: unknown; function?: { name?: unknown; arguments?: unknown } };
        const id = typeof item.id === "string" ? item.id : "";
        const name = typeof item.function?.name === "string" ? item.function.name : "tool";
        let args: unknown = item.function?.arguments ?? null;
        if (typeof args === "string") {
          try {
            args = JSON.parse(args);
          } catch {
            args = item.function?.arguments;
          }
        }
        const captured: CapturedTool = { toolName: name, toolCallId: id, toolArgs: args, toolResult: null, content: "" };
        if (id) calls.set(id, captured);
        ordered.push(captured);
      }
    }
    if (message.role === "tool") {
      const id = typeof record.tool_call_id === "string" ? record.tool_call_id : "";
      const content = messageText(message);
      const existing = id ? calls.get(id) : undefined;
      if (existing) {
        existing.toolResult = content;
        existing.content = content;
      } else {
        ordered.push({ toolName: "tool", toolCallId: id, toolArgs: null, toolResult: content, content });
      }
    }
  }
  return ordered;
}

function emptyForward(status: number, json: unknown, assistantText = ""): ForwardResult {
  const settled = { assistantText, inputTokens: null, outputTokens: null, toolTurns: [] as CapturedTool[] };
  return { status, json, stream: null, finished: Promise.resolve(settled), ...settled };
}

function sseChunk(content: string): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`);
}

function sseDone(): Uint8Array {
  return new TextEncoder().encode("data: [DONE]\n\n");
}

function openaiShape(text: string, model: string, inputTokens: number | null, outputTokens: number | null) {
  return {
    id: "zelezo",
    object: "chat.completion",
    model,
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: text } }],
    usage: { prompt_tokens: inputTokens, completion_tokens: outputTokens },
  };
}

function assistantFromOpenAI(payload: unknown): { text: string; inputTokens: number | null; outputTokens: number | null } {
  if (!payload || typeof payload !== "object") return { text: "", inputTokens: null, outputTokens: null };
  const record = payload as Record<string, unknown>;
  const usage = record.usage && typeof record.usage === "object" ? (record.usage as Record<string, unknown>) : {};
  const choice = Array.isArray(record.choices) ? record.choices[0] : null;
  const message = choice && typeof choice === "object" ? (choice as Record<string, unknown>).message : null;
  const content = message && typeof message === "object" ? (message as Record<string, unknown>).content : "";
  return {
    text: textContent(content),
    inputTokens: typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : null,
    outputTokens: typeof usage.completion_tokens === "number" ? usage.completion_tokens : null,
  };
}

async function readError(response: { text: () => Promise<string> }): Promise<string> {
  try {
    return (await response.text()).slice(0, 500);
  } catch {
    return "The model request failed.";
  }
}

function toolTurnsFromOpenAI(payload: unknown): CapturedTool[] {
  if (!payload || typeof payload !== "object") return [];
  const choice = Array.isArray((payload as { choices?: unknown }).choices) ? (payload as { choices: unknown[] }).choices[0] : null;
  const message = choice && typeof choice === "object" ? (choice as { message?: unknown }).message : null;
  if (!message || typeof message !== "object") return [];
  return turnsFromMessages([{ role: "assistant", content: "", tool_calls: (message as { tool_calls?: unknown }).tool_calls } as ChatMessage]);
}

type StreamState = {
  text: string;
  tools: Map<number, CapturedTool>;
  inputTokens: number | null;
  outputTokens: number | null;
};

async function readUpstreamSse(
  body: ReadableStream<Uint8Array>,
  pick: (payload: Record<string, unknown>, state: StreamState) => void,
  passthrough: boolean,
): Promise<{ stream: ReadableStream<Uint8Array>; finished: ForwardResult["finished"] }> {
  let resolveFinished: (value: Awaited<ForwardResult["finished"]>) => void = () => undefined;
  const finished = new Promise<Awaited<ForwardResult["finished"]>>((resolve) => {
    resolveFinished = resolve;
  });
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const state: StreamState = { text: "", tools: new Map(), inputTokens: null, outputTokens: null };
      try {
        while (true) {
          const step = await reader.read();
          if (step.done) break;
          if (passthrough) controller.enqueue(step.value);
          const before = state.text;
          buffer += decoder.decode(step.value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const data = trimmed.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            try {
              const payload = JSON.parse(data) as Record<string, unknown>;
              pick(payload, state);
            } catch {
              // Ignore keepalives and partial JSON.
            }
          }
          if (!passthrough && state.text.length > before.length) controller.enqueue(sseChunk(state.text.slice(before.length)));
        }
        if (!passthrough) controller.enqueue(sseDone());
        controller.close();
      } catch (error) {
        controller.error(error);
      } finally {
        resolveFinished({
          assistantText: state.text,
          inputTokens: state.inputTokens,
          outputTokens: state.outputTokens,
          toolTurns: [...state.tools.values()],
        });
      }
    },
  });
  return { stream, finished };
}

export async function forwardChat(input: {
  provider: ProviderId;
  apiKey: string;
  baseUrl: string | null;
  model: string;
  messages: ChatMessage[];
  stream?: boolean;
  fetchImpl?: FetchLike;
}): Promise<ForwardResult> {
  const fetchImpl = input.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const provider = providerById(input.provider);
  if (!provider) return emptyForward(400, { error: "Unknown provider." });
  const base = (input.baseUrl || provider.defaultBaseUrl).replace(/\/$/, "");

  if (provider.style === "anthropic") {
    const system = input.messages.filter((message) => message.role === "system").map(messageText).join("\n");
    const messages = input.messages
      .filter((message) => message.role === "user" || message.role === "assistant")
      .map((message) => ({ role: message.role, content: messageText(message) }));
    const response = await fetchImpl(`${base}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": input.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: input.model,
        max_tokens: 1024,
        stream: input.stream === true,
        system: system || undefined,
        messages,
      }),
    });
    if (!response.ok) {
      const detail = await readError(response);
      return emptyForward(response.status, { error: detail }, detail);
    }
    if (input.stream && response.body) {
      const streamed = await readUpstreamSse(
        response.body,
        (payload, state) => {
          const delta = payload.delta;
          if (delta && typeof delta === "object" && "text" in delta && typeof delta.text === "string") state.text += delta.text;
          const usage = payload.usage;
          if (usage && typeof usage === "object") {
            const record = usage as Record<string, unknown>;
            if (typeof record.input_tokens === "number") state.inputTokens = record.input_tokens;
            if (typeof record.output_tokens === "number") state.outputTokens = record.output_tokens;
          }
        },
        false,
      );
      return {
        status: 200,
        json: { object: "chat.completion.chunk" },
        assistantText: "",
        inputTokens: null,
        outputTokens: null,
        toolTurns: [],
        stream: streamed.stream,
        finished: streamed.finished,
      };
    }
    const payload = (await response.json()) as Record<string, unknown>;
    const blocks = Array.isArray(payload.content) ? payload.content : [];
    const text = blocks
      .map((block) => (block && typeof block === "object" && "text" in block && typeof block.text === "string" ? block.text : ""))
      .join("");
    const usage = payload.usage && typeof payload.usage === "object" ? (payload.usage as Record<string, unknown>) : {};
    const inputTokens = typeof usage.input_tokens === "number" ? usage.input_tokens : null;
    const outputTokens = typeof usage.output_tokens === "number" ? usage.output_tokens : null;
    const settled = { assistantText: text, inputTokens, outputTokens, toolTurns: [] as CapturedTool[] };
    return { status: 200, json: openaiShape(text, input.model, inputTokens, outputTokens), stream: null, finished: Promise.resolve(settled), ...settled };
  }

  if (provider.style === "google") {
    const contents = input.messages
      .filter((message) => message.role !== "system")
      .map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: messageText(message) }],
      }));
    const system = input.messages.filter((message) => message.role === "system").map(messageText).join("\n");
    const response = await fetchImpl(`${base}/models/${encodeURIComponent(input.model)}:generateContent?key=${encodeURIComponent(input.apiKey)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contents,
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      }),
    });
    if (!response.ok) {
      const detail = await readError(response);
      return emptyForward(response.status, { error: detail }, detail);
    }
    const payload = (await response.json()) as Record<string, unknown>;
    const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
    const first = candidates[0] && typeof candidates[0] === "object" ? (candidates[0] as Record<string, unknown>) : {};
    const content = first.content && typeof first.content === "object" ? (first.content as Record<string, unknown>) : {};
    const parts = Array.isArray(content.parts) ? content.parts : [];
    const text = parts
      .map((part) => (part && typeof part === "object" && "text" in part && typeof part.text === "string" ? part.text : ""))
      .join("");
    const usage = payload.usageMetadata && typeof payload.usageMetadata === "object" ? (payload.usageMetadata as Record<string, unknown>) : {};
    const inputTokens = typeof usage.promptTokenCount === "number" ? usage.promptTokenCount : null;
    const outputTokens = typeof usage.candidatesTokenCount === "number" ? usage.candidatesTokenCount : null;
    const settled = { assistantText: text, inputTokens, outputTokens, toolTurns: [] as CapturedTool[] };
    return { status: 200, json: openaiShape(text, input.model, inputTokens, outputTokens), stream: null, finished: Promise.resolve(settled), ...settled };
  }

  const response = await fetchImpl(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${input.apiKey}` },
    body: JSON.stringify({ model: input.model, messages: input.messages, stream: input.stream === true }),
  });
  if (!response.ok) {
    const detail = await readError(response);
    return emptyForward(response.status, { error: detail }, detail);
  }
  if (input.stream && response.body) {
    const streamed = await readUpstreamSse(response.body, (payload, state) => {
      const choice = Array.isArray(payload.choices) ? payload.choices[0] : null;
      const delta = choice && typeof choice === "object" ? (choice as { delta?: Record<string, unknown> }).delta : undefined;
      if (delta && typeof delta.content === "string") state.text += delta.content;
      if (delta && Array.isArray(delta.tool_calls)) {
        for (const call of delta.tool_calls) {
          if (!call || typeof call !== "object") continue;
          const item = call as { index?: unknown; id?: unknown; function?: { name?: unknown; arguments?: unknown } };
          const index = typeof item.index === "number" ? item.index : state.tools.size;
          const current = state.tools.get(index) ?? {
            toolName: "tool",
            toolCallId: "",
            toolArgs: "",
            toolResult: null,
            content: "",
          };
          if (typeof item.id === "string") current.toolCallId = item.id;
          if (typeof item.function?.name === "string") current.toolName = item.function.name;
          if (typeof item.function?.arguments === "string") current.toolArgs = `${current.toolArgs ?? ""}${item.function.arguments}`;
          state.tools.set(index, current);
        }
      }
      const usage = payload.usage;
      if (usage && typeof usage === "object") {
        const record = usage as Record<string, unknown>;
        if (typeof record.prompt_tokens === "number") state.inputTokens = record.prompt_tokens;
        if (typeof record.completion_tokens === "number") state.outputTokens = record.completion_tokens;
      }
    }, true);
    return {
      status: 200,
      json: { object: "chat.completion.chunk" },
      assistantText: "",
      inputTokens: null,
      outputTokens: null,
      toolTurns: [],
      stream: streamed.stream,
      finished: streamed.finished.then((final) => ({
        ...final,
        toolTurns: final.toolTurns.map((turn) => {
          if (typeof turn.toolArgs !== "string") return turn;
          try {
            return { ...turn, toolArgs: JSON.parse(turn.toolArgs) };
          } catch {
            return turn;
          }
        }),
      })),
    };
  }
  const payload = await response.json();
  const picked = assistantFromOpenAI(payload);
  const toolTurns = toolTurnsFromOpenAI(payload);
  const settled = { assistantText: picked.text, inputTokens: picked.inputTokens, outputTokens: picked.outputTokens, toolTurns };
  return { status: 200, json: payload, stream: null, finished: Promise.resolve(settled), ...settled };
}
