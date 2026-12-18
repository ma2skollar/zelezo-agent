import type { Agent, Email, Mailbox, Person, Project, PullRequest } from "./types.ts";

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export const projectShell: Project = {
  id: "lindenhof",
  name: "Email module",
  client: "Hausverwaltung Lindenhof",
  request: "",
  tokenLimit: 800_000,
};

export const people: Person[] = [
  { id: "ira", name: "Ira", role: "admin", tokenLimit: 0 },
  { id: "lena", name: "Lena", role: "pm", tokenLimit: 250_000 },
  { id: "tom", name: "Tom", role: "developer", tokenLimit: 180_000 },
  { id: "sara", name: "Sara", role: "developer", tokenLimit: 200_000 },
];

export const agents: Agent[] = [
  {
    id: "lena-grok",
    name: "Grok Build",
    ownerId: "lena",
    runId: "lindenhof-mailbox",
    runUrl: "https://cursor.com/agents",
    runStartedAt: minutesAgo(180),
    runPausedAt: minutesAgo(140),
    tokens: 210_000,
  },
  {
    id: "tom-grok",
    name: "Grok Build",
    ownerId: "tom",
    runId: "lindenhof-sort",
    runUrl: "https://cursor.com/agents",
    runStartedAt: minutesAgo(48),
    runPausedAt: null,
    tokens: 128_400,
  },
  {
    id: "sara-grok",
    name: "Grok Build",
    ownerId: "sara",
    runId: "lindenhof-drafts",
    runUrl: "https://cursor.com/agents",
    runStartedAt: minutesAgo(36),
    runPausedAt: minutesAgo(34),
    tokens: 64_200,
  },
];

export const mailboxes: Mailbox[] = [
  { id: "alias", address: "lindenhof@agency.example", label: "Project alias" },
  { id: "support", address: "support@lindenhof.example", label: "Client mailbox" },
  { id: "lena", address: "lena@agency.example", label: "Lena" },
  { id: "tom", address: "tom@agency.example", label: "Tom" },
  { id: "sara", address: "sara@agency.example", label: "Sara" },
  { id: "intake", address: "intake+lindenhof@agency.example", label: "Intake" },
];

export const emails: Email[] = [
  {
    id: "heat-1",
    threadId: "heat",
    subject: "Please also sort mails about heating failures into Urgent.",
    body: "Hello Lena, when a tenant writes about heating, cold water, or a boiler, please file it as Urgent before the usual rent and document piles. We had two cold apartments last week that sat in the general folder.",
    from: "Mara Klein <mara@lindenhof.example>",
    mailboxId: "alias",
    at: "2026-12-18T08:05:00.000Z",
    triage: "feedback",
    taskId: null,
    hintAssigneeId: "lena",
    hint: "Mailbox rules sit with Lena.",
  },
  {
    id: "heat-2",
    threadId: "heat",
    subject: "Re: Please also sort mails about heating failures into Urgent.",
    body: "Tom, copying you because the sorter is yours. The same note should apply if the mail only reaches you.",
    from: "Mara Klein <mara@lindenhof.example>",
    mailboxId: "tom",
    at: "2026-12-18T08:18:00.000Z",
    triage: "feedback",
    taskId: null,
    hintAssigneeId: "lena",
    hint: "Same thread as the project alias. Mailbox rules sit with Lena.",
  },
  {
    id: "tone",
    threadId: "tone",
    subject: "The automatic replies sound wrong",
    body: "A tenant forwarded this to me. The draft we sent about a broken radiator reads like a form letter and never mentions the caretaker’s hours. Can the knowledge base be used before anything goes out?",
    from: "Hausmeister <hausmeister@lindenhof.example>",
    mailboxId: "lena",
    at: "2026-12-18T08:22:00.000Z",
    triage: "feedback",
    taskId: null,
    hintAssigneeId: "sara",
    hint: "Reply drafts sit with Sara.",
  },
  {
    id: "internal",
    threadId: "internal",
    subject: "Can sorting ignore internal @lindenhof.example senders?",
    body: "Staff mail keeps landing in the tenant piles. If the sender is @lindenhof.example, skip the tenant sorter and leave it for us.",
    from: "Mara Klein <mara@lindenhof.example>",
    mailboxId: "tom",
    at: "2026-12-18T08:40:00.000Z",
    triage: "change",
    taskId: null,
    hintAssigneeId: "tom",
    hint: "Sorting rules sit with Tom.",
  },
  {
    id: "access",
    threadId: "access",
    subject: "Who can open the shared mailbox?",
    body: "We connected the house mailbox, but two colleagues still see a permissions error. Who should be allowed in, and is the connection finished?",
    from: "Mara Klein <mara@lindenhof.example>",
    mailboxId: "support",
    at: "2026-12-18T09:05:00.000Z",
    triage: "question",
    taskId: null,
    hintAssigneeId: "lena",
    hint: "Mailbox access sits with Lena.",
  },
  {
    id: "repair-mail",
    threadId: "repair",
    subject: "Repair requests: should we draft a reply?",
    body: "When a tenant reports a repair, do we write a reply draft from the house notes, or only forward it to the caretaker? Sara, this is blocking the drafts.",
    from: "Mara Klein <mara@lindenhof.example>",
    mailboxId: "sara",
    at: "2026-12-18T09:12:00.000Z",
    triage: "question",
    taskId: "reply-drafts",
    hintAssigneeId: "sara",
    hint: "Already on Sara’s drafts task.",
  },
];

const pulls = "https://github.com/ma2skollar/zelezo-agent/pulls";

export const pullRequests: PullRequest[] = [
  {
    id: "pr-mailbox",
    title: "Connect the Lindenhof mailbox",
    status: "merged",
    authorId: "lena",
    taskId: "connect-mailbox",
    agentId: "lena-grok",
    url: pulls,
  },
  {
    id: "pr-sort",
    title: "Sort tenant mail and skip internal senders",
    status: "open",
    authorId: "tom",
    taskId: "sort-mail",
    agentId: "tom-grok",
    url: pulls,
  },
  {
    id: "pr-drafts",
    title: "Draft replies from the house notes",
    status: "draft",
    authorId: "sara",
    taskId: "reply-drafts",
    agentId: "sara-grok",
    url: pulls,
  },
];

export const seatIds = new Set(people.map((person) => person.id));
