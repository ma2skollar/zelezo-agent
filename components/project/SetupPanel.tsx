"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { providerCatalog } from "@/lib/domain/providers";
import type { CredentialView, TokenScope, TokenView } from "@/lib/domain/types";

const scopeChoices: TokenScope[] = ["mcp", "proxy", "ingest", "read"];

export function SetupPanel({
  seat,
  credentials,
  tokens,
  onSaved,
}: {
  seat: string | null;
  credentials: CredentialView[];
  tokens: TokenView[];
  onSaved: () => void;
}) {
  const [provider, setProvider] = useState<(typeof providerCatalog)[number]["id"]>("openai");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState<string>(providerCatalog[0].defaultModel);
  const [label, setLabel] = useState("");
  const [tokenName, setTokenName] = useState("Laptop");
  const [scopes, setScopes] = useState<TokenScope[]>(["mcp", "proxy", "ingest", "read"]);
  const [issued, setIssued] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const chosen = providerCatalog.find((item) => item.id === provider) ?? providerCatalog[0];

  async function saveKey(event: FormEvent) {
    event.preventDefault();
    if (!seat) return;
    setError(null);
    const response = await fetch("/api/credentials", {
      method: "POST",
      headers: { "content-type": "application/json", "x-zelezo-person": seat },
      body: JSON.stringify({ provider, apiKey, defaultModel: model || chosen.defaultModel, label }),
    });
    const body = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(body.error ?? "The key was not saved.");
      return;
    }
    setApiKey("");
    onSaved();
  }

  async function mint(event: FormEvent) {
    event.preventDefault();
    if (!seat) return;
    setError(null);
    const response = await fetch("/api/tokens", {
      method: "POST",
      headers: { "content-type": "application/json", "x-zelezo-person": seat },
      body: JSON.stringify({ name: tokenName, scopes }),
    });
    const body = (await response.json()) as { token?: string; error?: string };
    if (!response.ok || !body.token) {
      setError(body.error ?? "The token was not created.");
      return;
    }
    setIssued(body.token);
    onSaved();
  }

  return (
    <section aria-label="Model setup" className="flex min-w-0 flex-col gap-6">
      <h2 className="font-display text-3xl">Setup</h2>
      {!seat ? <p className="text-sm text-muted">Pick a seat before saving a key.</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-copper-deep">
          {error}
        </p>
      ) : null}
      <form className="flex flex-col gap-3 rounded-[28px] border border-line bg-card p-5" onSubmit={saveKey}>
        <h3 className="text-lg">Model key</h3>
        <p className="text-sm leading-6 text-muted">The key stays on the server. The room stores only the encrypted value.</p>
        <select
          aria-label="Provider"
          value={provider}
          onChange={(event) => {
            const next = providerCatalog.find((item) => item.id === event.target.value) ?? providerCatalog[0];
            setProvider(next.id);
            setModel(next.defaultModel);
          }}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        >
          {providerCatalog.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <input
          aria-label="Default model"
          value={model}
          onChange={(event) => setModel(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
        <input
          aria-label="Key label"
          value={label}
          placeholder="Label"
          onChange={(event) => setLabel(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
        <input
          aria-label="API key"
          value={apiKey}
          type="password"
          autoComplete="off"
          placeholder="API key"
          onChange={(event) => setApiKey(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
        <Button type="submit" disabled={!seat || apiKey.trim().length === 0}>
          Save key
        </Button>
        <ul className="flex flex-col gap-1 text-sm text-muted">
          {credentials.map((item) => (
            <li key={item.id}>
              {item.label} · {item.provider} · {item.defaultModel}
            </li>
          ))}
        </ul>
      </form>
      <form className="flex flex-col gap-3 rounded-[28px] border border-line bg-card p-5" onSubmit={mint}>
        <h3 className="text-lg">Access token</h3>
        <p className="text-sm leading-6 text-muted">Use this token as the API key for the proxy and for MCP. It is shown once.</p>
        <input
          aria-label="Token name"
          value={tokenName}
          onChange={(event) => setTokenName(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
        <div className="flex flex-wrap gap-3 text-sm">
          {scopeChoices.map((scope) => (
            <label key={scope} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={scopes.includes(scope)}
                onChange={() =>
                  setScopes((current) => (current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]))
                }
              />
              {scope}
            </label>
          ))}
        </div>
        <Button type="submit" disabled={!seat || tokenName.trim().length === 0 || scopes.length === 0}>
          Create token
        </Button>
        {issued ? (
          <p className="break-all rounded-2xl bg-paper px-3 py-2 font-mono text-xs" role="status">
            {issued}
          </p>
        ) : null}
        <ul className="text-sm text-muted">
          {tokens.map((token) => (
            <li key={token.id}>
              {token.name} · {token.scopes.join(", ")}
              {token.revoked ? " · revoked" : ""}
              {token.revoked ? null : (
                <button
                  type="button"
                  className="ml-2 text-copper-deep"
                  onClick={() => {
                    if (!seat) return;
                    void fetch(`/api/tokens/${encodeURIComponent(token.id)}`, {
                      method: "DELETE",
                      headers: { "x-zelezo-person": seat },
                    }).then(() => onSaved());
                  }}
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      </form>
      <div className="rounded-[28px] border border-line bg-card p-5 text-sm leading-6">
        <h3 className="text-lg">Connect an external agent</h3>
        <p className="mt-2 text-muted">Point an OpenAI-compatible client at the proxy. Put the provider in the model id.</p>
        <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-2xl bg-paper p-3 font-mono text-xs">{`BASE_URL ${origin}/api/proxy/v1
API key: the access token
model: openai:gpt-4.1-mini
header X-Zelezo-Task-Id: <task id>
or POST ${origin}/api/proxy/v1/t/<task id>/chat/completions

MCP ${origin}/mcp
Authorization: Bearer <token with mcp scope>`}</pre>
        <p className="mt-3 text-muted">A local hook can post turns when the tool cannot use the proxy:</p>
        <pre className="mt-3 overflow-x-auto whitespace-pre-wrap rounded-2xl bg-paper p-3 font-mono text-xs">{`curl -X POST ${origin}/api/ingest/turns \\
  -H "authorization: Bearer $ZELEZO_TOKEN" \\
  -H "content-type: application/json" \\
  -d '{"taskId":"<task uuid>","provider":"anthropic","model":"claude","turns":[{"role":"user","content":"prompt"},{"role":"assistant","content":"output"}]}'`}</pre>
      </div>
    </section>
  );
}
