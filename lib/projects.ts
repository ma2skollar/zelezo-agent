import type { PresenceMember, Project } from "@/types";

const members: PresenceMember[] = [
  { id: "you", name: "You", role: "In the room", kind: "human", online: true },
  { id: "plan", name: "Plan", role: "Agent", kind: "agent", online: true },
  { id: "build", name: "Build", role: "Agent", kind: "agent", online: true },
  { id: "review", name: "Review", role: "Agent", kind: "agent", online: true },
];

const demoProject: Project = {
  id: "demo",
  name: "Northline Studio",
  client: "Northline",
  summary:
    "A spring homepage for a small clothing label. The room is aligning the brief, the next edit, and the review before anything ships.",
  members,
  cards: [
    {
      id: "hero",
      title: "Rewrite the homepage hero",
      detail: "Lead with the spring collection. One sentence, one picture, one action.",
      column: "doing",
    },
    {
      id: "photo",
      title: "Confirm the photography budget",
      detail: "Ask the client before anyone commissions a new shoot.",
      column: "brief",
    },
    {
      id: "about",
      title: "Draft the about page in their voice",
      detail: "Use the words from the kickoff notes. Do not invent a founding story.",
      column: "brief",
    },
    {
      id: "nav",
      title: "Accessibility pass on the nav",
      detail: "Keyboard order, contrast, and a skip link.",
      column: "review",
    },
  ],
  filePath: "components/home/Hero.tsx",
  diff: [
    { kind: "context", text: "export function Hero() {" },
    { kind: "context", text: "  return (" },
    { kind: "del", text: '    <section className="py-24 text-center">' },
    { kind: "add", text: '    <section className="px-6 py-20">' },
    { kind: "add", text: '      <p className="text-sm">Spring collection</p>' },
    { kind: "del", text: "      <h1>Welcome to our website</h1>" },
    { kind: "add", text: "      <h1>Clothes for the first warm week.</h1>" },
    { kind: "add", text: '      <a href="#collection">Shop the edit</a>' },
    { kind: "context", text: "    </section>" },
    { kind: "context", text: "  );" },
    { kind: "context", text: "}" },
  ],
  notes: [
    {
      id: "contrast",
      author: "Review",
      severity: "change",
      body: "The eyebrow text is too light on the photograph. Put it on the paper background, or darken the overlay until the sentence is readable.",
    },
    {
      id: "scope",
      author: "Review",
      severity: "note",
      body: "The link target matches the plan. Leave the about-page copy out of this diff.",
    },
  ],
};

export function getProject(projectId: string): Project {
  if (projectId === demoProject.id) {
    return demoProject;
  }

  return {
    id: projectId,
    name: projectId,
    client: "New client",
    summary: "A fresh room. Add the first task, then ask an agent to shape the work.",
    members,
    cards: [],
    filePath: "",
    diff: [],
    notes: [],
  };
}
