export const providerCatalog = [
  {
    id: "openai",
    label: "OpenAI",
    defaultModel: "gpt-4.1-mini",
    defaultBaseUrl: "https://api.openai.com/v1",
    style: "openai",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    defaultModel: "claude-sonnet-4-5",
    defaultBaseUrl: "https://api.anthropic.com",
    style: "anthropic",
  },
  {
    id: "xai",
    label: "xAI",
    defaultModel: "grok-4.7",
    defaultBaseUrl: "https://api.x.ai/v1",
    style: "openai",
  },
  {
    id: "google",
    label: "Google",
    defaultModel: "gemini-2.5-flash",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    style: "google",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    defaultModel: "openai/gpt-4.1-mini",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    style: "openai",
  },
  {
    id: "ollama",
    label: "Ollama",
    defaultModel: "llama3.1",
    defaultBaseUrl: "http://127.0.0.1:11434/v1",
    style: "openai",
  },
] as const;

export type ProviderId = (typeof providerCatalog)[number]["id"];
export type ProviderStyle = (typeof providerCatalog)[number]["style"];

export function providerById(id: string) {
  return providerCatalog.find((provider) => provider.id === id) ?? null;
}

export function providerLabel(id: string): string {
  return providerById(id)?.label ?? id;
}
