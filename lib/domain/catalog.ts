import type { Agent, Person, Project } from "./types.ts";

export const projectShell: Project = {
  id: "lindenhof",
  name: "Email module",
  client: "Hausverwaltung Lindenhof",
  request: "",
};

export const people: Person[] = [
  { id: "lena", name: "Lena", role: "pm" },
  { id: "tom", name: "Tom", role: "developer" },
  { id: "sara", name: "Sara", role: "developer" },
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
