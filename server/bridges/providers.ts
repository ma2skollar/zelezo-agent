import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText } from "ai";

export function languageModel(input: {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl?: string | null;
}) {
  switch (input.provider) {
    case "openai":
      return createOpenAI({ apiKey: input.apiKey }).languageModel(input.model);
    case "anthropic":
      return createAnthropic({ apiKey: input.apiKey }).languageModel(input.model);
    case "google":
      return createGoogleGenerativeAI({ apiKey: input.apiKey }).languageModel(input.model);
    case "openrouter":
      return createOpenAICompatible({
        name: "openrouter",
        apiKey: input.apiKey,
        baseURL: input.baseUrl || "https://openrouter.ai/api/v1",
      }).languageModel(input.model);
    case "ollama":
      return createOpenAICompatible({
        name: "ollama",
        apiKey: input.apiKey || "ollama",
        baseURL: input.baseUrl || "http://127.0.0.1:11434/v1",
      }).languageModel(input.model);
    default:
      throw new Error(`No in-app model for ${input.provider}.`);
  }
}

export async function completeWithProvider(input: {
  provider: string;
  apiKey: string;
  model: string;
  baseUrl?: string | null;
  prompt: string;
}): Promise<string> {
  const { text } = await generateText({
    model: languageModel(input),
    abortSignal: AbortSignal.timeout(25_000),
    prompt: input.prompt,
  });
  return text;
}
