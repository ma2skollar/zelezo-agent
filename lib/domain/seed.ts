import { taskId as taskIds, userId } from "./ids.ts";
import { emptyRoom, reduce } from "./reduce.ts";
import type { Person, Project, RoomEvent, RoomState } from "./types.ts";

const lindenhof: Project = {
  id: "lindenhof",
  name: "Email module",
  client: "Hausverwaltung Lindenhof",
  request: "",
  createdAt: "2026-12-18T07:00:00.000Z",
};

function person(id: string, name: string, role: Person["role"]): Person {
  return { id, name, role, email: null, memberships: [{ projectId: lindenhof.id, role }] };
}

const lindenhofPeople: Person[] = [
  person(userId.lena, "Lena", "pm"),
  person(userId.tom, "Tom", "developer"),
  person(userId.sara, "Sara", "developer"),
];

const projectId = lindenhof.id;

function at(hours: string, minutes: string): string {
  return `2026-12-18T${hours}:${minutes}:00.000Z`;
}

function event(input: Omit<RoomEvent, "projectId">): RoomEvent {
  return { projectId, ...input };
}

const request =
  "We need one shared mailbox for the house, a way to sort what tenants send us, reply drafts that use our house notes, and a test on 50 real tenant emails before we trust it.";

/** Lindenhof board seed — people and tasks only. Agents are pulled live from Cursor. */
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
    actorId: userId.lena,
    taskId: taskIds.connectMailbox,
    body: "Connect the shared mailbox",
    status: "up_next",
  }),
  event({
    id: "evt-assign-mailbox",
    type: "task_assigned",
    at: at("07", "15"),
    actorId: userId.lena,
    taskId: taskIds.connectMailbox,
    personId: userId.lena,
    agentId: null,
    body: "Connect the shared mailbox",
  }),
  event({
    id: "evt-mailbox-done",
    type: "status_changed",
    at: at("07", "41"),
    actorId: userId.lena,
    taskId: taskIds.connectMailbox,
    status: "done",
    body: "The shared mailbox is connected.",
  }),
  event({
    id: "evt-create-sort",
    type: "task_created",
    at: at("08", "05"),
    actorId: userId.lena,
    taskId: taskIds.sortMail,
    body: "Sort incoming tenant emails",
    status: "up_next",
  }),
  event({
    id: "evt-assign-sort",
    type: "task_assigned",
    at: at("08", "06"),
    actorId: userId.lena,
    taskId: taskIds.sortMail,
    personId: userId.tom,
    agentId: null,
    body: "Sort incoming tenant emails",
  }),
  event({
    id: "evt-sort-doing",
    type: "status_changed",
    at: at("08", "07"),
    actorId: userId.tom,
    taskId: taskIds.sortMail,
    status: "in_progress",
    body: "Tom started sorting the mailbox.",
  }),
  event({
    id: "evt-create-replies",
    type: "task_created",
    at: at("08", "20"),
    actorId: userId.lena,
    taskId: taskIds.replyDrafts,
    body: "Reply drafts from the knowledge base",
    status: "up_next",
  }),
  event({
    id: "evt-assign-replies",
    type: "task_assigned",
    at: at("08", "21"),
    actorId: userId.lena,
    taskId: taskIds.replyDrafts,
    personId: userId.sara,
    agentId: null,
    body: "Reply drafts from the knowledge base",
  }),
  event({
    id: "evt-create-test",
    type: "task_created",
    at: at("08", "30"),
    actorId: userId.lena,
    taskId: taskIds.testMail,
    personId: userId.lena,
    body: "Test with 50 real tenant emails",
    status: "up_next",
  }),
  event({
    id: "evt-assign-test",
    type: "task_assigned",
    at: at("08", "31"),
    actorId: userId.lena,
    taskId: taskIds.testMail,
    personId: userId.lena,
    body: "Test with 50 real tenant emails",
  }),
];

export function initialRoom(): RoomState {
  const base = emptyRoom();
  return seedEvents.reduce(reduce, { ...base, project: { ...lindenhof }, people: lindenhofPeople.map((item) => ({ ...item, memberships: item.memberships.map((membership) => ({ ...membership })) })) });
}
