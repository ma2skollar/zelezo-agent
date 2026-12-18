import { createXai } from "@ai-sdk/xai";
import { generateText } from "ai";

export async function completeWithGrok(apiKey: string, model: string, prompt: string): Promise<string> {
  const { text } = await generateText({
    model: createXai({ apiKey })(model),
    abortSignal: AbortSignal.timeout(25_000),
    prompt,
  });
  return text;
}
