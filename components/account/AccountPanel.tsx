"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { roleLabel } from "@/lib/domain/catalog";
import type { CursorKeyStatus, PersonRole } from "@/lib/domain/types";

type KeyState = CursorKeyStatus["state"] | "checking";

export function AccountPanel({
  name,
  role,
  githubLogin,
  platformAdmin,
}: {
  name: string;
  role: PersonRole;
  githubLogin: string | null;
  platformAdmin: boolean;
}) {
  const [apiKey, setApiKey] = useState("");
  const [state, setState] = useState<KeyState>("checking");
  const [detail, setDetail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/account/cursor")
      .then(async (response) => {
        const body = (await response.json()) as { state?: KeyState; detail?: string | null; error?: string };
        if (cancelled) return;
        if (!response.ok || !body.state) {
          setError(body.error ?? "The saved key could not be checked.");
          setState("missing");
          return;
        }
        setState(body.state);
        setDetail(body.detail ?? null);
      })
      .catch(() => {
        if (cancelled) return;
        setError("The saved key could not be checked.");
        setState("missing");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const response = await fetch("/api/account/cursor", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apiKey }),
    });
    const body = (await response.json()) as { error?: string; state?: KeyState; detail?: string | null };
    setPending(false);
    if (!response.ok || !body.state) {
      setError(body.error ?? "The Cursor key was not saved.");
      return;
    }
    setApiKey("");
    setState(body.state);
    setDetail(body.detail ?? null);
  }

  async function remove() {
    setPending(true);
    setError(null);
    const response = await fetch("/api/account/cursor", { method: "DELETE" });
    const body = (await response.json()) as { error?: string };
    setPending(false);
    if (!response.ok) {
      setError(body.error ?? "The Cursor key was not removed.");
      return;
    }
    setState("missing");
    setDetail(null);
  }

  const saved = state === "healthy" || state === "invalid" || state === "unreadable";
  const status =
    state === "checking"
      ? "Checking the key saved on this account."
      : state === "healthy"
        ? "A Cursor key is saved and Cursor accepted it. The Agents tab loads agents from that key."
        : state === "invalid"
          ? `A Cursor key is saved, but Cursor rejected it. ${detail ?? ""}`.trim()
          : state === "unreadable"
            ? detail ?? "A Cursor key is saved, but it could not be opened."
            : "No Cursor key is saved on this account. Paste the key from the Cursor account where you start Grok Build agents.";

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-6 py-10">
      <div>
        <Link href="/project" className="text-sm text-muted">
          Back to the project
        </Link>
        <h1 className="mt-3 font-display text-4xl">Your account</h1>
      </div>
      <section className="rounded-[28px] border border-line bg-card p-5">
        <p className="text-sm text-muted">{roleLabel(role)}</p>
        <h2 className="mt-1 font-display text-3xl">{name}</h2>
        <p className="mt-3 text-sm leading-6">
          {platformAdmin
            ? "This is the platform admin account. It signs in with a password."
            : `GitHub username ${githubLogin ?? "not linked"}.`}
        </p>
        {platformAdmin ? (
          <Link href="/admin" className="mt-4 inline-flex text-sm underline">
            Manage GitHub users
          </Link>
        ) : null}
      </section>
      <form className="flex flex-col gap-3 rounded-[28px] border border-line bg-card p-5" onSubmit={save}>
        <h2 className="text-lg">Cursor API key</h2>
        <p className="text-sm leading-6 text-muted" role="status">
          {status}
        </p>
        <input
          aria-label="Cursor API key"
          type="password"
          autoComplete="off"
          value={apiKey}
          placeholder="Cursor API key"
          onChange={(event) => setApiKey(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
        {error ? (
          <p role="alert" className="text-sm text-copper-deep">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={pending || state === "checking" || apiKey.trim().length < 8}
            className="h-10 rounded-full bg-ink px-4 text-sm text-card disabled:opacity-50"
          >
            {pending ? "Saving" : saved ? "Replace key" : "Save key"}
          </button>
          {saved ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => void remove()}
              className="h-10 rounded-full border border-line px-4 text-sm disabled:opacity-50"
            >
              Remove key
            </button>
          ) : null}
        </div>
      </form>
      <form action="/api/auth/logout" method="post">
        <button type="submit" className="text-sm text-muted underline">
          Sign out
        </button>
      </form>
    </main>
  );
}
