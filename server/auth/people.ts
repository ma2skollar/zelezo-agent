import type { Person, PersonRole } from "../../lib/domain/types.ts";

export const PLATFORM_ADMIN_ID = "admin";

const roles = new Set<PersonRole>(["admin", "pm", "developer"]);

export function isRole(value: string): value is PersonRole {
  return roles.has(value as PersonRole);
}

export function githubLogin(value: string): string | null {
  const login = value.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/.test(login)) return null;
  if (login === PLATFORM_ADMIN_ID) return null;
  return login;
}

export function platformAdmin(projectId: string): Person {
  return {
    id: PLATFORM_ADMIN_ID,
    name: "Admin",
    role: "admin",
    email: null,
    memberships: [{ projectId, role: "admin" }],
  };
}

export function projectMember(personId: string, name: string, role: PersonRole, projectId: string): Person {
  return {
    id: personId,
    name: name.trim() || personId,
    role,
    email: null,
    memberships: [{ projectId, role }],
  };
}
