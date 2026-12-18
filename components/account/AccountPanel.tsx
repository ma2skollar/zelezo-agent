"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { roleLabel } from "@/lib/domain/catalog";
import type { PersonRole } from "@/lib/domain/types";

export function AccountPanel({
  name,
  role,
  githubLogin,
  platformAdmin,
  grokLinked,
}: {
  name: string;
  role: PersonRole;
  githubLogin: string | null;
  platformAdmin: boolean;
  grokLinked: boolean;
}) {
  const [apiKey, setApiKey] = useState("");
  const [linked, setLinked] = useState(grokLinked);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const response = await fetch("/api/account/grok", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apiKey }),
    });
    const body = (await response.json()) as { error?: string };
    setPending(false);
    if (!response.ok) {
      setError(body.error ?? "The Grok key was not saved.");
      return;
    }
    setApiKey("");
    setLinked(true);
  }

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
        <h2 className="text-lg">Grok</h2>
        <p className="text-sm leading-6 text-muted">
          {linked ? "A Grok API key is saved for this account. Paste a new key to replace it." : "Add an xAI API key to link Grok to this account."}
        </p>
        <input
          aria-label="Grok API key"
          type="password"
          autoComplete="off"
          value={apiKey}
          placeholder="xAI API key"
          onChange={(event) => setApiKey(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
        {error ? (
          <p role="alert" className="text-sm text-copper-deep">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={pending || apiKey.trim().length === 0} className="h-10 rounded-full bg-ink px-4 text-sm text-card disabled:opacity-50">
          {pending ? "Saving" : linked ? "Replace Grok key" : "Link Grok"}
        </button>
      </form>
      <form action="/api/auth/logout" method="post">
        <button type="submit" className="text-sm text-muted underline">
          Sign out
        </button>
      </form>
    </main>
  );
}
