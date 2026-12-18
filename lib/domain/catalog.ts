import type { Agent, Person, Project } from "./types.ts";

export const projectShell: Project = {
  id: "lindenhof",
  name: "Email module",
  client: "Hausverwaltung Lindenhof",
  request: "",
};

export const people: Person[] = [
  { id: "lena", name: "Lena" },
  { id: "tom", name: "Tom" },
  { id: "sara", name: "Sara" },
];

export const agents: Agent[] = [
  { id: "grok", name: "Grok Build", ownerId: "lena", runtime: "grok" },
  { id: "claude", name: "Claude Code", ownerId: "tom", runtime: "claude" },
  { id: "opencode", name: "OpenCode", ownerId: "sara", runtime: "opencode" },
];

export const seatIds = new Set(people.map((person) => person.id));
