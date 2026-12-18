import { MongoClient, type Collection, type Filter } from "mongodb";
import type { AgentSession, Person, Project, RoomEvent, Task, Turn } from "../lib/domain/types.ts";
import {
  documentsFromRelational,
  asArray,
  emptyTask,
  mergeTask,
  pageLogs,
  pushLog,
  putQuestion,
  putSession,
  sessionsFrom,
  toTask,
  type ProjectDocument,
  type TaskDocument,
  type UserDocument,
} from "./documents.ts";
import { createMemoryStore, type PendingQuestion, type RoomStore, type StoredCredential, type StoredToken } from "./store.ts";

type Cached = { client: MongoClient; uri: string };

const globalCache = globalThis as { __zelezoMongo?: Cached };

export async function mongoDb(uri: string) {
  if (!globalCache.__zelezoMongo || globalCache.__zelezoMongo.uri !== uri) {
    const client = new MongoClient(uri);
    await client.connect();
    globalCache.__zelezoMongo = { client, uri };
  }
  return globalCache.__zelezoMongo.client.db("zelezo");
}

function stripId<T extends { id?: string }>(doc: (T & { _id?: unknown }) | null): T | null {
  if (!doc) return null;
  const copy = { ...doc };
  delete copy._id;
  if (!copy.id && doc._id) copy.id = String(doc._id);
  return copy;
}

/**
 * Document store. Three collections:
 * - `users` — one document per person, `_id` is the user UUID
 * - `tasks` — one document per task, `_id` is the task UUID; `assigneeIds` are user UUIDs,
 *   and each assignee's LLM logs live on `participants[].logs`
 * - `projects` — the board, including its event log and shared keys
 */
export async function createMongoStore(uri: string): Promise<RoomStore> {
  const database = await mongoDb(uri);
  const users = database.collection<UserDocument>("users");
  const tasks = database.collection<TaskDocument>("tasks");
  const projects = database.collection<ProjectDocument>("projects");
  await Promise.all([
    users.createIndex({ "tokens.tokenHash": 1 }),
    tasks.createIndex({ assigneeIds: 1 }),
    tasks.createIndex({ "participants.userId": 1 }),
    tasks.createIndex({ "participants.logs.sessionId": 1 }),
  ]);
  await migrateRelational(database, users, tasks, projects);

  async function updateTask(taskId: string, projectId: string, at: string, change: (doc: TaskDocument) => void): Promise<TaskDocument> {
    const existing = (await tasks.findOne({ _id: taskId })) ?? emptyTask({ id: taskId, projectId, at });
    change(existing);
    await tasks.replaceOne({ _id: taskId }, existing, { upsert: true });
    return existing;
  }

  async function pullCredential(id: string): Promise<void> {
    await users.updateMany({}, { $pull: { credentials: { id } } });
    await projects.updateMany({}, { $pull: { sharedCredentials: { id } } });
  }

  return {
    kind: "mongo",
    async loadEvents() {
      const docs = await projects.find({}).toArray();
      return docs.flatMap((doc) => asArray(doc.events).map((event) => ({ ...event })));
    },
    async appendEvent(event) {
      await projects.updateOne(
        { _id: event.projectId },
        {
          $setOnInsert: {
            name: "",
            client: "",
            request: "",
            createdAt: event.at,
            events: [],
            sharedCredentials: [],
          },
        },
        { upsert: true },
      );
      await projects.updateOne({ _id: event.projectId, "events.id": { $ne: event.id } }, { $push: { events: { ...event } } });
    },
    async loadSessions() {
      const docs = await tasks.find({}).toArray();
      return docs.flatMap((doc) => sessionsFrom(doc));
    },
    async saveSession(session) {
      await updateTask(session.taskId, session.projectId, session.startedAt, (doc) => putSession(doc, session));
    },
    async appendTurn(input) {
      const written: Turn[] = [];
      await updateTask(input.taskId, input.projectId, input.createdAt, (doc) => {
        written.push(pushLog(doc, input));
      });
      const turn = written[0];
      if (!turn) throw new Error("The turn was not stored.");
      return { ...turn };
    },
    async listTurns(filter) {
      const query: Filter<TaskDocument> = filter.taskId
        ? { _id: filter.taskId }
        : filter.personId
          ? ({ "participants.userId": filter.personId } as Filter<TaskDocument>)
          : filter.sessionId
            ? ({ "participants.logs.sessionId": filter.sessionId } as Filter<TaskDocument>)
            : {};
      const docs = await tasks.find(query).toArray();
      return pageLogs(docs, filter);
    },
    async loadCredentials() {
      const [userDocs, projectDocs] = await Promise.all([users.find({}).toArray(), projects.find({}).toArray()]);
      return [
        ...userDocs.flatMap((user) => asArray(user.credentials).map((credential) => ({ ...credential }))),
        ...projectDocs.flatMap((project) => asArray(project.sharedCredentials).map((credential) => ({ ...credential }))),
      ];
    },
    async saveCredential(credential) {
      await pullCredential(credential.id);
      if (credential.ownerPersonId) {
        await users.updateOne(
          { _id: credential.ownerPersonId },
          {
            $setOnInsert: { name: "", role: "developer", email: null, memberships: [], tokens: [] },
            $push: { credentials: { ...credential } },
          },
          { upsert: true },
        );
        return;
      }
      const projectId = credential.projectId ?? "lindenhof";
      await projects.updateOne(
        { _id: projectId },
        {
          $setOnInsert: {
            name: "",
            client: "",
            request: "",
            createdAt: credential.createdAt,
            events: [],
            sharedCredentials: [],
          },
        },
        { upsert: true },
      );
      await projects.updateOne({ _id: projectId }, { $push: { sharedCredentials: { ...credential } } });
    },
    async deleteCredential(id) {
      await pullCredential(id);
    },
    async loadTokens() {
      const docs = await users.find({}).toArray();
      return docs.flatMap((user) => asArray(user.tokens).map((token) => ({ ...token, scopes: [...asArray(token.scopes)] })));
    },
    async saveToken(token) {
      await users.updateMany({}, { $pull: { tokens: { id: token.id } } });
      await users.updateOne(
        { _id: token.personId },
        {
          $setOnInsert: { name: "", role: "developer", email: null, memberships: [], credentials: [] },
          $push: { tokens: { ...token, scopes: [...token.scopes] } },
        },
        { upsert: true },
      );
    },
    async saveQuestion(question) {
      await updateTask(question.taskId, question.projectId, question.answeredAt ?? new Date(0).toISOString(), (doc) => {
        putQuestion(doc, question);
      });
    },
    async saveTasks(next) {
      const ids = next.map((task) => task.id);
      await tasks.deleteMany({ _id: { $nin: ids } });
      for (const task of next) {
        const existing = await tasks.findOne({ _id: task.id });
        await tasks.replaceOne({ _id: task.id }, mergeTask(existing, task), { upsert: true });
      }
    },
    async loadTasks() {
      const docs = await tasks.find({}).toArray();
      return docs.map(toTask);
    },
    async saveProject(project) {
      const existing = await projects.findOne({ _id: project.id });
      const next: ProjectDocument = {
        _id: project.id,
        name: project.name,
        client: project.client,
        request: project.request,
        createdAt: project.createdAt,
        events: existing?.events ?? [],
        sharedCredentials: existing?.sharedCredentials ?? [],
      };
      await projects.replaceOne({ _id: project.id }, next, { upsert: true });
    },
    async loadProject() {
      const doc = await projects.find({}).limit(1).next();
      if (!doc) return null;
      return { id: doc._id, name: doc.name, client: doc.client, request: doc.request, createdAt: doc.createdAt };
    },
    async savePeople(next) {
      const ids = next.map((person) => person.id);
      await users.deleteMany({ _id: { $nin: ids } });
      for (const person of next) {
        await users.updateOne(
          { _id: person.id },
          {
            $set: {
              name: person.name,
              role: person.role,
              email: person.email,
              memberships: person.memberships,
            },
            $setOnInsert: { credentials: [], tokens: [] },
          },
          { upsert: true },
        );
      }
    },
    async loadPeople() {
      const docs = await users.find({ name: { $ne: "" } }).toArray();
      return docs.map((user) => ({
        id: user._id,
        name: user.name,
        role: user.role,
        email: user.email,
        memberships: asArray(user.memberships).map((membership) => ({ ...membership })),
      }));
    },
    async loadQuestions() {
      const docs = await tasks.find({}).toArray();
      return docs.flatMap((doc) => asArray(doc.questions).map((question) => ({ ...question, choices: [...asArray(question.choices)] })));
    },
  };
}

async function migrateRelational(
  database: ReturnType<MongoClient["db"]>,
  users: Collection<UserDocument>,
  tasks: Collection<TaskDocument>,
  projects: Collection<ProjectDocument>,
): Promise<void> {
  if ((await users.countDocuments()) > 0) return;
  const peopleCount = await database.collection("people").countDocuments();
  const eventCount = await database.collection("roomEvents").countDocuments();
  if (peopleCount === 0 && eventCount === 0) return;

  const [people, taskDocs, turns, sessions, events, credentials, tokens, questions, projectDoc] = await Promise.all([
    database.collection<Person & { _id?: unknown }>("people").find({}).toArray(),
    database.collection<Task & { _id?: unknown }>("tasks").find({}).toArray(),
    database.collection<Turn & { _id?: unknown }>("turns").find({}).toArray(),
    database.collection<AgentSession & { _id?: unknown }>("agentSessions").find({}).toArray(),
    database.collection<RoomEvent & { _id?: unknown }>("roomEvents").find({}).sort({ at: 1 }).toArray(),
    database.collection<StoredCredential & { _id?: unknown }>("providerCredentials").find({}).toArray(),
    database.collection<StoredToken & { _id?: unknown }>("apiTokens").find({}).toArray(),
    database.collection<PendingQuestion & { _id?: unknown }>("pendingQuestions").find({}).toArray(),
    database.collection<Project & { _id?: unknown }>("projects").find({}).limit(1).next(),
  ]);

  const board = documentsFromRelational({
    people: people.map((doc) => stripId(doc)!),
    tasks: taskDocs.map((doc) => stripId(doc)!),
    turns: turns.map((doc) => stripId(doc)!),
    sessions: sessions.map((doc) => stripId(doc)!),
    events: events.map((doc) => stripId(doc)!),
    credentials: credentials.map((doc) => stripId(doc)!),
    tokens: tokens.map((doc) => stripId(doc)!),
    questions: questions.map((doc) => stripId(doc)!),
    project: projectDoc ? stripId(projectDoc) : null,
  });

  if (board.project) await projects.replaceOne({ _id: board.project._id }, board.project, { upsert: true });
  for (const task of board.tasks.values()) await tasks.replaceOne({ _id: task._id }, task, { upsert: true });
  // Users last, so a crash before this point still sees an empty `users` collection and retries.
  for (const user of board.users.values()) await users.replaceOne({ _id: user._id }, user, { upsert: true });
}

export async function openStore(env: { MONGODB_URI?: string; [key: string]: string | undefined }): Promise<RoomStore> {
  if (!env.MONGODB_URI) return createMemoryStore();
  return await createMongoStore(env.MONGODB_URI);
}
