import { providerById, type ProviderId } from "../lib/domain/providers.ts";

export type ChatMessage = {
  role: string;
  content: unknown;
};

export type ForwardResult = {
  status: number;
  json: unknown;
  assistantText: string;
  inputTokens: number | null;
  outputTokens: number | null;
};

type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}>;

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

export async function forwardChat(input: {
  provider: ProviderId;
  apiKey: string;
  baseUrl: string | null;
  model: string;
  messages: ChatMessage[];
  fetchImpl?: FetchLike;
}): Promise<ForwardResult> {
  const fetchImpl = input.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const provider = providerById(input.provider);
  if (!provider) {
    return { status: 400, json: { error: "Unknown provider." }, assistantText: "", inputTokens: null, outputTokens: null };
  }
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
      body: JSON.stringify({ model: input.model, max_tokens: 1024, system: system || undefined, messages }),
    });
    if (!response.ok) {
      const detail = await readError(response);
      return { status: response.status, json: { error: detail }, assistantText: detail, inputTokens: null, outputTokens: null };
    }
    const payload = (await response.json()) as Record<string, unknown>;
    const blocks = Array.isArray(payload.content) ? payload.content : [];
    const text = blocks
      .map((block) => (block && typeof block === "object" && "text" in block && typeof block.text === "string" ? block.text : ""))
      .join("");
    const usage = payload.usage && typeof payload.usage === "object" ? (payload.usage as Record<string, unknown>) : {};
    const inputTokens = typeof usage.input_tokens === "number" ? usage.input_tokens : null;
    const outputTokens = typeof usage.output_tokens === "number" ? usage.output_tokens : null;
    return { status: 200, json: openaiShape(text, input.model, inputTokens, outputTokens), assistantText: text, inputTokens, outputTokens };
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
      return { status: response.status, json: { error: detail }, assistantText: detail, inputTokens: null, outputTokens: null };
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
    return { status: 200, json: openaiShape(text, input.model, inputTokens, outputTokens), assistantText: text, inputTokens, outputTokens };
  }

  const response = await fetchImpl(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${input.apiKey}` },
    body: JSON.stringify({ model: input.model, messages: input.messages }),
  });
  if (!response.ok) {
    const detail = await readError(response);
    return { status: response.status, json: { error: detail }, assistantText: detail, inputTokens: null, outputTokens: null };
  }
  const payload = await response.json();
  const picked = assistantFromOpenAI(payload);
  return { status: 200, json: payload, assistantText: picked.text, inputTokens: picked.inputTokens, outputTokens: picked.outputTokens };
}
