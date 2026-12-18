import type { Agent, Email, Mailbox, Person, Project, Task } from "./types.ts";

export const projectShell: Project = {
  id: "lindenhof",
  name: "Email module",
  client: "Hausverwaltung Lindenhof",
  request:
    "We need one shared mailbox for the house, a way to sort what tenants send us, reply drafts that use our house notes, and a test on 50 real tenant emails before we trust it.",
  createdAt: "2026-12-18T07:00:00.000Z",
  tokenLimit: 500_000,
};

function seat(id: string, name: string, role: Person["role"], email: string, tokenLimit: number): Person {
  return {
    id,
    name,
    role,
    email,
    tokenLimit,
    memberships: [{ projectId: projectShell.id, role }],
  };
}

export const people: Person[] = [
  seat("lena", "Lena", "pm", "lena@agency.example", 120_000),
  seat("tom", "Tom", "developer", "tom@agency.example", 180_000),
  seat("sara", "Sara", "developer", "sara@agency.example", 150_000),
];

/** Demo catalog agents removed — live agents come only from Cursor (`bc-…`). */
export const agents: Agent[] = [];

/** Starting board — not activity history. The activity feed stays empty until live events. */
export const seedTasks: Task[] = [
  {
    id: "connect-mailbox",
    title: "Connect the shared mailbox",
    assigneeId: "lena",
    assigneeIds: ["lena"],
    agentId: null,
    status: "done",
    projectId: projectShell.id,
    createdBy: "lena",
    createdAt: "2026-12-18T07:14:00.000Z",
    updatedAt: "2026-12-18T07:41:00.000Z",
  },
  {
    id: "sort-mail",
    title: "Sort incoming tenant emails",
    assigneeId: "tom",
    assigneeIds: ["tom"],
    agentId: null,
    status: "in_progress",
    projectId: projectShell.id,
    createdBy: "lena",
    createdAt: "2026-12-18T08:05:00.000Z",
    updatedAt: "2026-12-18T08:07:00.000Z",
  },
  {
    id: "reply-drafts",
    title: "Reply drafts from the knowledge base",
    assigneeId: "sara",
    assigneeIds: ["sara"],
    agentId: null,
    status: "up_next",
    projectId: projectShell.id,
    createdBy: "lena",
    createdAt: "2026-12-18T08:20:00.000Z",
    updatedAt: "2026-12-18T08:21:00.000Z",
  },
  {
    id: "test-mail",
    title: "Test with 50 real tenant emails",
    assigneeId: "lena",
    assigneeIds: ["lena"],
    agentId: null,
    status: "up_next",
    projectId: projectShell.id,
    createdBy: "lena",
    createdAt: "2026-12-18T08:30:00.000Z",
    updatedAt: "2026-12-18T08:31:00.000Z",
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
