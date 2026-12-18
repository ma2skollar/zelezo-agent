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

/** One Grok Build cloud agent per developer. */
export const agents: Agent[] = [
  {
    id: "grok-lena",
    name: "Grok Build · Lena",
    ownerId: "lena",
    runtime: "grok_build",
    runUrl: "https://cursor.com/agents",
  },
  {
    id: "grok-tom",
    name: "Grok Build · Tom",
    ownerId: "tom",
    runtime: "grok_build",
    runUrl: "https://cursor.com/agents",
  },
  {
    id: "grok-sara",
    name: "Grok Build · Sara",
    ownerId: "sara",
    runtime: "grok_build",
    runUrl: "https://cursor.com/agents",
  },
];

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
