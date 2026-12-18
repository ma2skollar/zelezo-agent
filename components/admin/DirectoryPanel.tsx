"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { roleLabel } from "@/lib/domain/catalog";
import type { PersonRole } from "@/lib/domain/types";

type User = { githubLogin: string; name: string; role: PersonRole };

export function DirectoryPanel({ initialUsers }: { initialUsers: User[] }) {
  const [users, setUsers] = useState(initialUsers);
  const [githubLogin, setGithubLogin] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<PersonRole>("developer");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function refresh() {
    const response = await fetch("/api/admin/users");
    const body = (await response.json()) as { users?: User[]; error?: string };
    if (!response.ok) {
      setError(body.error ?? "The directory could not be loaded.");
      return;
    }
    setUsers(body.users ?? []);
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const response = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ githubLogin, name, role }),
    });
    const body = (await response.json()) as { error?: string };
    setPending(false);
    if (!response.ok) {
      setError(body.error ?? "That user was not saved.");
      return;
    }
    setGithubLogin("");
    setName("");
    setRole("developer");
    await refresh();
  }

  async function remove(login: string) {
    setError(null);
    const response = await fetch(`/api/admin/users?login=${encodeURIComponent(login)}`, { method: "DELETE" });
    const body = (await response.json()) as { error?: string };
    if (!response.ok) {
      setError(body.error ?? "That user was not removed.");
      return;
    }
    await refresh();
  }

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-6 py-10">
      <div>
        <Link href="/project" className="text-sm text-muted">
          Back to the project
        </Link>
        <h1 className="mt-3 font-display text-4xl">People</h1>
        <p className="mt-2 text-sm leading-6 text-muted">Map a GitHub username to a role. Unmapped accounts cannot sign in.</p>
      </div>
      <form className="flex flex-col gap-3 rounded-[28px] border border-line bg-card p-5" onSubmit={add}>
        <input
          aria-label="GitHub username"
          value={githubLogin}
          placeholder="ma2skollar"
          onChange={(event) => setGithubLogin(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
        <input
          aria-label="Name"
          value={name}
          placeholder="Name"
          onChange={(event) => setName(event.target.value)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        />
        <select
          aria-label="Role"
          value={role}
          onChange={(event) => setRole(event.target.value as PersonRole)}
          className="h-10 rounded-full border border-line bg-paper px-4 text-sm"
        >
          <option value="developer">Developer</option>
          <option value="pm">Project manager</option>
          <option value="admin">Admin</option>
        </select>
        {error ? (
          <p role="alert" className="text-sm text-copper-deep">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={pending} className="h-10 rounded-full bg-ink px-4 text-sm text-card disabled:opacity-50">
          Save user
        </button>
      </form>
      <ul className="flex flex-col gap-2">
        {users.length === 0 ? <li className="text-sm text-muted">No GitHub users yet.</li> : null}
        {users.map((user) => (
          <li key={user.githubLogin} className="flex items-center justify-between gap-3 rounded-[28px] border border-line bg-card px-4 py-3">
            <div>
              <p className="font-medium">{user.githubLogin}</p>
              <p className="text-sm text-muted">
                {user.name} · {roleLabel(user.role)}
              </p>
            </div>
            <button type="button" className="text-sm text-muted underline" onClick={() => remove(user.githubLogin)}>
              Remove
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
