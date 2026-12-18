import { projectShell } from "./catalog.ts";
import { emptyRoom, reduce } from "./reduce.ts";
import type { RoomEvent, RoomState } from "./types.ts";

const projectId = projectShell.id;

function at(hours: string, minutes: string): string {
  return `2026-12-18T${hours}:${minutes}:00.000Z`;
}

function event(input: Omit<RoomEvent, "projectId">): RoomEvent {
  return { projectId, ...input };
}

const request =
  "We need one shared mailbox for the house, a way to sort what tenants send us, reply drafts that use our house notes, and a test on 50 real tenant emails before we trust it.";

export const seedEvents: RoomEvent[] = [
  event({
    id: "evt-request",
    type: "client_request",
    at: at("07", "02"),
    actorId: "client",
    body: request,
  }),
  event({
    id: "evt-create-mailbox",
    type: "task_created",
    at: at("07", "14"),
    actorId: "lena",
    taskId: "connect-mailbox",
    body: "Connect the shared mailbox",
    status: "up_next",
  }),
  event({
    id: "evt-assign-mailbox",
    type: "task_assigned",
    at: at("07", "15"),
    actorId: "lena",
    taskId: "connect-mailbox",
    personId: "lena",
    agentId: "grok-lena",
    body: "Connect the shared mailbox",
  }),
  event({
    id: "evt-mailbox-doing",
    type: "status_changed",
    at: at("07", "16"),
    actorId: "grok-lena",
    taskId: "connect-mailbox",
    status: "in_progress",
    body: "Grok Build picked up the mailbox.",
  }),
  event({
    id: "evt-mailbox-update",
    type: "agent_update",
    at: at("07", "40"),
    actorId: "grok-lena",
    agentId: "grok-lena",
    taskId: "connect-mailbox",
    body: "The shared mailbox is connected.",
  }),
  event({
    id: "evt-mailbox-done",
    type: "status_changed",
    at: at("07", "41"),
    actorId: "grok-lena",
    taskId: "connect-mailbox",
    status: "done",
    body: "The shared mailbox is connected.",
  }),
  event({
    id: "evt-create-sort",
    type: "task_created",
    at: at("08", "05"),
    actorId: "lena",
    taskId: "sort-mail",
    body: "Sort incoming tenant emails",
    status: "up_next",
  }),
  event({
    id: "evt-assign-sort",
    type: "task_assigned",
    at: at("08", "06"),
    actorId: "lena",
    taskId: "sort-mail",
    personId: "tom",
    agentId: "grok-tom",
    body: "Sort incoming tenant emails",
  }),
  event({
    id: "evt-sort-doing",
    type: "status_changed",
    at: at("08", "07"),
    actorId: "grok-tom",
    taskId: "sort-mail",
    status: "in_progress",
    body: "Grok Build is sorting the mailbox.",
  }),
  event({
    id: "evt-sort-update",
    type: "agent_update",
    at: at("08", "12"),
    actorId: "grok-tom",
    agentId: "grok-tom",
    taskId: "sort-mail",
    body: "Reading the shared mailbox. 14 unread threads from tenants.",
  }),
  event({
    id: "evt-create-replies",
    type: "task_created",
    at: at("08", "20"),
    actorId: "lena",
    taskId: "reply-drafts",
    body: "Reply drafts from the knowledge base",
    status: "up_next",
  }),
  event({
    id: "evt-assign-replies",
    type: "task_assigned",
    at: at("08", "21"),
    actorId: "lena",
    taskId: "reply-drafts",
    personId: "sara",
    agentId: "grok-sara",
    body: "Reply drafts from the knowledge base",
  }),
  event({
    id: "evt-replies-need",
    type: "status_changed",
    at: at("08", "22"),
    actorId: "grok-sara",
    taskId: "reply-drafts",
    status: "needs_input",
    body: "Grok Build needs a decision before it drafts.",
  }),
  event({
    id: "q-repair",
    type: "question",
    at: at("08", "24"),
    actorId: "grok-sara",
    agentId: "grok-sara",
    taskId: "reply-drafts",
    personId: "sara",
    body: "Repair requests: write a reply draft, or only forward them to the caretaker?",
    choices: ["Write a reply draft", "Only forward to the caretaker"],
  }),
  event({
    id: "evt-create-test",
    type: "task_created",
    at: at("08", "30"),
    actorId: "lena",
    taskId: "test-mail",
    personId: "lena",
    body: "Test with 50 real tenant emails",
    status: "up_next",
  }),
  event({
    id: "evt-assign-test",
    type: "task_assigned",
    at: at("08", "31"),
    actorId: "lena",
    taskId: "test-mail",
    personId: "lena",
    body: "Test with 50 real tenant emails",
  }),
];

export function initialRoom(): RoomState {
  return seedEvents.reduce(reduce, emptyRoom());
}
