import type { Agent, Person, Project } from "./types.ts";

export const projectShell: Project = {
  id: "project",
  name: "Project",
  client: "",
  request: "",
  createdAt: "2026-12-18T00:00:00.000Z",
};

export const people: Person[] = [];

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
