import type { Snapshot } from "./types.ts";

function ownsTask(task: { assigneeId: string | null; assigneeIds: string[] }, personId: string): boolean {
  return task.assigneeId === personId || task.assigneeIds.includes(personId);
}

/** What one signed-in person is allowed to see. Admins and project managers see the project. */
export function viewFor(snapshot: Snapshot, personId: string): Snapshot {
  const person = snapshot.people.find((item) => item.id === personId);
  if (!person) {
    return {
      ...snapshot,
      people: [],
      agents: [],
      tasks: [],
      questions: [],
      events: [],
      sessions: [],
      credentials: [],
      tokens: [],
      liveAgents: [],
      cursorUsage: { accounts: [], lastSyncedAt: null },
      cursorSync: { ...snapshot.cursorSync, connectedPersonIds: [], keys: [], lastError: null },
    };
  }
  if (person.role === "admin" || person.role === "pm") return snapshot;
  const tasks = snapshot.tasks.filter((task) => ownsTask(task, personId));
  const taskIds = new Set(tasks.map((task) => task.id));
  return {
    ...snapshot,
    people: snapshot.people.filter((item) => item.id === personId),
    agents: snapshot.agents.filter((agent) => agent.ownerId === personId),
    tasks,
    questions: snapshot.questions.filter((question) => question.personId === personId || taskIds.has(question.taskId)),
    events: snapshot.events.filter(
      (event) => event.actorId === personId || event.personId === personId || (event.taskId ? taskIds.has(event.taskId) : false),
    ),
    sessions: snapshot.sessions.filter((session) => session.personId === personId || taskIds.has(session.taskId)),
    credentials: snapshot.credentials.filter((item) => item.ownerPersonId === personId || item.ownerPersonId === null),
    tokens: snapshot.tokens.filter((item) => item.personId === personId),
    liveAgents: snapshot.liveAgents.filter((agent) => agent.ownerId === personId),
    cursorUsage: {
      ...snapshot.cursorUsage,
      accounts: snapshot.cursorUsage.accounts.filter((account) => account.personId === personId),
    },
    cursorSync: {
      ...snapshot.cursorSync,
      connectedPersonIds: snapshot.cursorSync.connectedPersonIds.filter((id) => id === personId),
      keys: snapshot.cursorSync.keys.filter((item) => item.personId === personId),
      lastError: null,
    },
  };
}
