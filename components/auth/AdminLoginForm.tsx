"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function AdminLoginForm() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const response = await fetch("/api/auth/admin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const body = (await response.json()) as { error?: string };
    setPending(false);
    if (!response.ok) {
      setError(body.error ?? "Those credentials are not valid.");
      return;
    }
    router.push("/admin");
    router.refresh();
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      <label className="flex flex-col gap-1 text-sm">
        Username
        <input
          aria-label="Username"
          autoComplete="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Password
        <input
          aria-label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
      </label>
      {error ? (
        <p role="alert" className="text-sm text-copper-deep">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className="h-10 rounded-full bg-ink px-4 text-sm text-card disabled:opacity-50">
        {pending ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}
