export type AgentId = "plan" | "build" | "review";

export type ColumnId = "brief" | "doing" | "review";

export type BoardCard = {
  id: string;
  title: string;
  detail: string;
  column: ColumnId;
};

export type PresenceMember = {
  id: string;
  name: string;
  role: string;
  kind: "human" | "agent";
  online: boolean;
};

export type DiffLine = {
  kind: "context" | "add" | "del";
  text: string;
};

export type ReviewNote = {
  id: string;
  author: string;
  body: string;
  severity: "note" | "change";
};

export type Project = {
  id: string;
  name: string;
  client: string;
  summary: string;
  cards: BoardCard[];
  members: PresenceMember[];
  filePath: string;
  diff: DiffLine[];
  notes: ReviewNote[];
};

export const agentRoster: {
  id: AgentId;
  label: string;
  promise: string;
  suggestions: string[];
}[] = [
  {
    id: "plan",
    label: "Plan",
    promise: "Turns a brief into tasks the room can see.",
    suggestions: [
      "Split the homepage refresh into tasks a person can finish this week.",
      "What is still undecided with the client?",
    ],
  },
  {
    id: "build",
    label: "Build",
    promise: "Writes the next small change the plan already agreed.",
    suggestions: [
      "Draft a homepage hero component for the spring collection.",
      "Show the smallest edit that adds an accessible skip link.",
    ],
  },
  {
    id: "review",
    label: "Review",
    promise: "Reads the diff before anyone ships it.",
    suggestions: [
      "Review the hero for accessibility and scope.",
      "Would you ship this to the client today?",
    ],
  },
];
