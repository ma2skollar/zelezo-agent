import assert from "node:assert/strict";
import test from "node:test";
import { forwardChat, splitModel, taskTag, turnsFromMessages, type ChatMessage } from "./llm-proxy.ts";

test("model ids can name the provider, and a task tag is a fallback", () => {
  assert.deepEqual(splitModel("openai:gpt-4.1-mini"), { provider: "openai", model: "gpt-4.1-mini" });
  assert.equal(taskTag([{ role: "user", content: "Work on [task:sort-mail] today." }]), "sort-mail");
});

test("the proxy records the assistant text from an OpenAI-compatible response", async () => {
  let seenKey = "";
  const result = await forwardChat({
    provider: "openai",
    apiKey: "sk-real",
    baseUrl: "https://example.test/v1",
    model: "gpt-4.1-mini",
    messages: [{ role: "user", content: "Hello" }],
    fetchImpl: async (_url, init) => {
      seenKey = init?.headers?.authorization ?? "";
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { role: "assistant", content: "Filed the thread." } }],
          usage: { prompt_tokens: 3, completion_tokens: 4 },
        }),
        text: async () => "",
      };
    },
  });
  assert.equal(seenKey, "Bearer sk-real");
  assert.equal(result.assistantText, "Filed the thread.");
  assert.equal(result.inputTokens, 3);
  assert.equal(result.outputTokens, 4);
});

test("Anthropic responses are returned in the OpenAI chat shape", async () => {
  const result = await forwardChat({
    provider: "anthropic",
    apiKey: "sk-ant",
    baseUrl: "https://api.anthropic.com",
    model: "claude-sonnet-4-5",
    messages: [{ role: "user", content: "Hello" }],
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ content: [{ type: "text", text: "Draft ready." }], usage: { input_tokens: 2, output_tokens: 3 } }),
      text: async () => "",
    }),
  });
  assert.equal(result.assistantText, "Draft ready.");
  const body = result.json as { choices: { message: { content: string } }[] };
  assert.equal(body.choices[0]?.message.content, "Draft ready.");
});

test("a streamed completion is teed into the assistant text", async () => {
  const sse = [
    'data: {"choices":[{"delta":{"content":"Filed"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":" it."},"finish_reason":"stop"}]}\n\n',
    "data: [DONE]\n\n",
  ].join("");
  const result = await forwardChat({
    provider: "openai",
    apiKey: "sk-real",
    baseUrl: "https://example.test/v1",
    model: "gpt-4.1-mini",
    stream: true,
    messages: [{ role: "user", content: "Hello" }],
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
      text: async () => "",
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(sse));
          controller.close();
        },
      }),
    }),
  });
  assert.ok(result.stream);
  const reader = result.stream.getReader();
  while (!(await reader.read()).done) {
    // Drain so the tee finishes.
  }
  const final = await result.finished;
  assert.equal(final.assistantText, "Filed it.");
});

test("tool calls in a chat are captured", () => {
  const turns = turnsFromMessages([
    {
      role: "assistant",
      content: "",
      tool_calls: [{ id: "call-1", function: { name: "ask_team", arguments: "{\"body\":\"Ship it?\"}" } }],
    },
    { role: "tool", content: "Yes", tool_call_id: "call-1" },
  ] as unknown as ChatMessage[]);
  assert.equal(turns[0]?.toolName, "ask_team");
  assert.equal(turns[0]?.toolResult, "Yes");
});
