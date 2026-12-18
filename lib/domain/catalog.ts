import { userId } from "./ids.ts";
import type { Agent, Person, Project } from "./types.ts";

export const projectShell: Project = {
  id: "lindenhof",
  name: "Email module",
  client: "Hausverwaltung Lindenhof",
  request: "",
  createdAt: "2026-12-18T07:00:00.000Z",
};

function seat(id: string, name: string, role: Person["role"]): Person {
  return {
    id,
    name,
    role,
    email: null,
    memberships: [{ projectId: projectShell.id, role }],
  };
}

export const people: Person[] = [
  seat(userId.lena, "Lena", "pm"),
  seat(userId.tom, "Tom", "developer"),
  seat(userId.sara, "Sara", "developer"),
];

/** Demo catalog agents removed — live agents come only from Cursor (`bc-…`). */
export const agents: Agent[] = [];

export const seatIds = new Set(people.map((person) => person.id));

export function roleLabel(role: Person["role"]): string {
  switch (role) {
    case "admin":
      return "Admin";
    case "pm":
      return "Project manager";
    case "developer":
      return "Developer";
  }
}
