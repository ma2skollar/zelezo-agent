import { MongoClient, type Collection, type Document, type Filter } from "mongodb";
import type { AgentSession, Person, Project, RoomEvent, Task, Turn } from "../lib/domain/types.ts";
import {
  createMemoryStore,
  type PendingQuestion,
  type RoomStore,
  type StoredCredential,
  type StoredToken,
  type TurnInput,
} from "./store.ts";

type Cached = { client: MongoClient; uri: string };

const globalCache = globalThis as { __zelezoMongo?: Cached };

function withoutId<T extends { id: string }>(doc: (T & { _id?: string }) | null): T | null {
  if (!doc) return null;
  const copy = { ...doc };
  delete copy._id;
  return copy;
}

export async function createMongoStore(uri: string): Promise<RoomStore> {
  if (!globalCache.__zelezoMongo || globalCache.__zelezoMongo.uri !== uri) {
    const client = new MongoClient(uri);
    await client.connect();
    globalCache.__zelezoMongo = { client, uri };
  }
  const db = globalCache.__zelezoMongo.client.db("zelezo");
  await Promise.all([
    db.collection("roomEvents").createIndex({ projectId: 1, at: -1 }),
    db.collection("turns").createIndex({ taskId: 1, createdAt: 1 }),
    db.collection("turns").createIndex({ personId: 1, createdAt: -1 }),
    db.collection("turns").createIndex({ sessionId: 1, seq: 1 }, { unique: true }),
    db.collection("apiTokens").createIndex({ tokenHash: 1 }, { unique: true }),
    db.collection("tasks").createIndex({ projectId: 1, status: 1 }),
    db.collection("agentSessions").createIndex({ taskId: 1, startedAt: -1 }),
    db.collection("agentSessions").createIndex({ personId: 1, lastActivityAt: -1 }),
    db.collection("providerCredentials").createIndex({ ownerPersonId: 1, provider: 1 }),
    db.collection("pendingQuestions").createIndex({ status: 1, projectId: 1 }),
  ]);

  const events = db.collection<RoomEvent & { _id: string }>("roomEvents");
  const sessions = db.collection<AgentSession & { _id: string }>("agentSessions");
  const turns = db.collection<Turn & { _id: string }>("turns");
  const credentials = db.collection<StoredCredential & { _id: string }>("providerCredentials");
  const tokens = db.collection<StoredToken & { _id: string }>("apiTokens");
  const questions = db.collection<PendingQuestion & { _id: string }>("pendingQuestions");
  const tasks = db.collection<Task & { _id: string }>("tasks");
  const projects = db.collection<Project & { _id: string }>("projects");
  const people = db.collection<Person & { _id: string }>("people");

  async function upsert(collection: unknown, doc: { id: string }) {
    const col = collection as Collection<Document>;
    const filter = { _id: doc.id } as unknown as Filter<Document>;
    await col.updateOne(filter, { $set: { ...doc, _id: doc.id } }, { upsert: true });
  }

  return {
    kind: "mongo",
    async loadEvents() {
      const docs = await events.find({}).sort({ at: 1 }).toArray();
      return docs.map((doc) => withoutId(doc)!);
    },
    async appendEvent(event) {
      await events.updateOne({ _id: event.id }, { $setOnInsert: { ...event, _id: event.id } }, { upsert: true });
    },
    async loadSessions() {
      const docs = await sessions.find({}).sort({ startedAt: 1 }).toArray();
      return docs.map((doc) => withoutId(doc)!);
    },
    async saveSession(session) {
      await upsert(sessions, session);
    },
    async appendTurn(input: TurnInput) {
      const latest = await turns.find({ sessionId: input.sessionId }).sort({ seq: -1 }).limit(1).next();
      const seq = (latest?.seq ?? 0) + 1;
      const turn: Turn = { ...input, id: input.id ?? `turn-${input.sessionId}-${seq}`, seq };
      await turns.insertOne({ ...turn, _id: turn.id });
      return turn;
    },
    async listTurns(filter) {
      const limit = Math.min(Math.max(filter.limit ?? 100, 1), 500);
      const query: Record<string, unknown> = {};
      if (filter.taskId) query.taskId = filter.taskId;
      if (filter.personId) query.personId = filter.personId;
      if (filter.sessionId) query.sessionId = filter.sessionId;
      if (filter.before) {
        const cursor = await turns.findOne({ _id: filter.before });
        if (cursor) {
          query.$or = [
            { createdAt: { $lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, seq: { $lt: cursor.seq } },
          ];
        }
      }
      const docs = await turns.find(query).sort({ createdAt: -1, seq: -1 }).limit(limit + 1).toArray();
      const more = docs.length > limit;
      const page = docs.slice(0, limit).reverse().map((doc) => withoutId(doc)!);
      return { turns: page, nextCursor: more ? (page[0]?.id ?? null) : null };
    },
    async loadCredentials() {
      const docs = await credentials.find({}).toArray();
      return docs.map((doc) => withoutId(doc)!);
    },
    async saveCredential(credential) {
      await upsert(credentials, credential);
    },
    async deleteCredential(id) {
      await credentials.deleteOne({ _id: id });
    },
    async loadTokens() {
      const docs = await tokens.find({}).toArray();
      return docs.map((doc) => withoutId(doc)!);
    },
    async saveToken(token) {
      await upsert(tokens, token);
    },
    async saveQuestion(question) {
      await upsert(questions, question);
    },
    async loadQuestions() {
      const docs = await questions.find({}).toArray();
      return docs.map((doc) => withoutId(doc)!);
    },
    async saveTasks(next) {
      await Promise.all(next.map((task) => upsert(tasks, task)));
    },
    async loadTasks() {
      const docs = await tasks.find({}).toArray();
      return docs.map((doc) => withoutId(doc)!);
    },
    async saveProject(project) {
      await upsert(projects, project);
    },
    async loadProject() {
      const doc = await projects.find({}).limit(1).next();
      return doc ? withoutId(doc) : null;
    },
    async savePeople(next) {
      await Promise.all(next.map((person) => upsert(people, person)));
    },
    async loadPeople() {
      const docs = await people.find({}).toArray();
      return docs.map((doc) => withoutId(doc)!);
    },
  };
}

export async function openStore(env: { MONGODB_URI?: string; [key: string]: string | undefined }): Promise<RoomStore> {
  if (!env.MONGODB_URI) return createMemoryStore();
  return await createMongoStore(env.MONGODB_URI);
}
