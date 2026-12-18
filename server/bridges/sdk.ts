import { generateText, isStepCount, tool } from "ai";
import { z } from "zod";
import { languageModel } from "./providers.ts";
import { grokModel } from "./grok.ts";
import type { AgentBridge } from "./types.ts";

export type SdkToolCall = {
  id: string;
  name: string;
  args: unknown;
  result: unknown;
};

export class SdkBridge implements AgentBridge {
  readonly kind = "sdk" as const;
  readonly id: string;

  constructor(id: string) {
    this.id = id;
  }

  start(): void {}

  onAssigned(): void {}

  onAnswer(): void {}
}

export async function runWithSdkTools(input: {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl?: string | null;
  prompt: string;
  askTeam: (body: string, choices: string[]) => Promise<string>;
  postUpdate: (body: string) => void;
}): Promise<{ text: string; toolCalls: SdkToolCall[]; asked: boolean }> {
  const toolCalls: SdkToolCall[] = [];
  let asked = false;
  let seq = 0;
  const model =
    input.provider === "xai"
      ? grokModel(input.apiKey, input.model)
      : languageModel({
          provider: input.provider,
          apiKey: input.apiKey,
          model: input.model,
          baseUrl: input.baseUrl,
        });
  const result = await generateText({
    model,
    abortSignal: AbortSignal.timeout(14 * 60 * 1000),
    stopWhen: isStepCount(4),
    prompt: input.prompt,
    tools: {
      post_update: tool({
        description: "Post a progress update the team can see on the task.",
        inputSchema: z.object({ body: z.string().min(1) }),
        execute: async ({ body }) => {
          input.postUpdate(body);
          const id = `tool-${seq++}`;
          toolCalls.push({ id, name: "post_update", args: { body }, result: { ok: true } });
          return { ok: true };
        },
      }),
      ask_team: tool({
        description: "Ask the team a question and wait for the answer.",
        inputSchema: z.object({
          body: z.string().min(1),
          choices: z.array(z.string().min(1)).min(2).max(3),
        }),
        execute: async ({ body, choices }) => {
          asked = true;
          const answer = await input.askTeam(body, choices);
          const id = `tool-${seq++}`;
          toolCalls.push({ id, name: "ask_team", args: { body, choices }, result: answer });
          return { answer };
        },
      }),
    },
  });
  return { text: result.text, toolCalls, asked };
}
