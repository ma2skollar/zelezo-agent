import type { PersonRole } from "../../lib/domain/types.ts";
import { mongoDb } from "../mongo-store.ts";

export type DirectoryUser = {
  githubLogin: string;
  name: string;
  role: PersonRole;
  personId: string;
};

export type SessionRecord = {
  id: string;
  kind: "admin" | "user";
  personId: string;
  githubLogin: string | null;
  expiresAt: number;
};

export type PendingLogin = {
  id: string;
  state: string;
  expiresAt: number;
};

export type AuthStore = {
  userByLogin(login: string): Promise<DirectoryUser | null>;
  users(): Promise<DirectoryUser[]>;
  saveUser(user: DirectoryUser): Promise<void>;
  deleteUser(login: string): Promise<void>;
  createSession(input: Omit<SessionRecord, "id" | "expiresAt">, now?: number): Promise<SessionRecord>;
  session(id: string, now?: number): Promise<SessionRecord | null>;
  deleteSession(id: string): Promise<void>;
  savePending(pending: PendingLogin): Promise<void>;
  pending(id: string, now?: number): Promise<PendingLogin | null>;
  deletePending(id: string): Promise<void>;
};

const SESSION_MS = 14 * 24 * 60 * 60 * 1000;

function normalize(login: string): string {
  return login.trim().replace(/^@/, "").toLowerCase();
}

function randomId(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("hex");
}

export function memoryAuthStore(): AuthStore {
  const users = new Map<string, DirectoryUser>();
  const sessions = new Map<string, SessionRecord>();
  const pending = new Map<string, PendingLogin>();
  return {
    async userByLogin(login) {
      return users.get(normalize(login)) ?? null;
    },
    async users() {
      return [...users.values()];
    },
    async saveUser(user) {
      const githubLogin = normalize(user.githubLogin);
      users.set(githubLogin, { ...user, githubLogin, personId: user.personId || githubLogin });
    },
    async deleteUser(login) {
      users.delete(normalize(login));
    },
    async createSession(input, now = Date.now()) {
      const session: SessionRecord = { ...input, id: randomId(), expiresAt: now + SESSION_MS };
      sessions.set(session.id, session);
      return session;
    },
    async session(id, now = Date.now()) {
      const found = sessions.get(id);
      if (!found || found.expiresAt <= now) {
        sessions.delete(id);
        return null;
      }
      return found;
    },
    async deleteSession(id) {
      sessions.delete(id);
    },
    async savePending(next) {
      pending.set(next.id, next);
    },
    async pending(id, now = Date.now()) {
      const found = pending.get(id);
      if (!found || found.expiresAt <= now) {
        pending.delete(id);
        return null;
      }
      return found;
    },
    async deletePending(id) {
      pending.delete(id);
    },
  };
}

async function mongoAuthStore(uri: string): Promise<AuthStore> {
  const db = await mongoDb(uri);
  const users = db.collection<DirectoryUser & { _id: string }>("directory");
  const sessions = db.collection<SessionRecord & { _id: string }>("sessions");
  const pending = db.collection<PendingLogin & { _id: string }>("oauth_pending");
  return {
    async userByLogin(login) {
      const doc = await users.findOne({ _id: normalize(login) });
      return doc ? { githubLogin: doc.githubLogin, name: doc.name, role: doc.role, personId: doc.personId } : null;
    },
    async users() {
      const docs = await users.find({}).toArray();
      return docs.map((doc) => ({ githubLogin: doc.githubLogin, name: doc.name, role: doc.role, personId: doc.personId }));
    },
    async saveUser(user) {
      const githubLogin = normalize(user.githubLogin);
      await users.updateOne(
        { _id: githubLogin },
        { $set: { githubLogin, name: user.name, role: user.role, personId: user.personId || githubLogin } },
        { upsert: true },
      );
    },
    async deleteUser(login) {
      await users.deleteOne({ _id: normalize(login) });
    },
    async createSession(input, now = Date.now()) {
      const session: SessionRecord = { ...input, id: randomId(), expiresAt: now + SESSION_MS };
      await sessions.insertOne({ ...session, _id: session.id });
      return session;
    },
    async session(id, now = Date.now()) {
      const doc = await sessions.findOne({ _id: id });
      if (!doc) return null;
      if (doc.expiresAt <= now) {
        await sessions.deleteOne({ _id: id });
        return null;
      }
      return { id: doc._id, kind: doc.kind, personId: doc.personId, githubLogin: doc.githubLogin, expiresAt: doc.expiresAt };
    },
    async deleteSession(id) {
      await sessions.deleteOne({ _id: id });
    },
    async savePending(next) {
      await pending.updateOne({ _id: next.id }, { $set: { state: next.state, expiresAt: next.expiresAt } }, { upsert: true });
    },
    async pending(id, now = Date.now()) {
      const doc = await pending.findOne({ _id: id });
      if (!doc) return null;
      if (doc.expiresAt <= now) {
        await pending.deleteOne({ _id: id });
        return null;
      }
      return { id: doc._id, state: doc.state, expiresAt: doc.expiresAt };
    },
    async deletePending(id) {
      await pending.deleteOne({ _id: id });
    },
  };
}

const KEY = "__zelezoAuth";
type GlobalAuth = typeof globalThis & { [KEY]?: AuthStore | Promise<AuthStore> };

export function authStore(): AuthStore | Promise<AuthStore> {
  const root = globalThis as GlobalAuth;
  if (root[KEY]) return root[KEY];
  const uri = process.env.MONGODB_URI?.trim();
  const created = uri ? mongoAuthStore(uri) : memoryAuthStore();
  root[KEY] = created;
  return created;
}

export async function directory(): Promise<AuthStore> {
  return authStore();
}
