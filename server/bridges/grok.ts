import { createXai } from "@ai-sdk/xai";
import { generateText } from "ai";

export function grokModel(apiKey: string, model: string) {
  return createXai({ apiKey })(model);
}

export async function completeWithGrok(apiKey: string, model: string, prompt: string): Promise<string> {
  const { text } = await generateText({
    model: grokModel(apiKey, model),
    abortSignal: AbortSignal.timeout(25_000),
    prompt,
  });
  return text;
}
