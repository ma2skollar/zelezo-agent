import { MongoClient } from "mongodb";
import type { BoardRecord } from "./room.ts";
import type { ShareClient } from "./share.ts";

const DB_NAME = "zelezo";
const BOARD_ID = "lindenhof";
const LEADER_ID = "lindenhof";
const LEASE_MS = 12_000;

type BoardDoc = {
  _id: string;
  revision: number;
  state: BoardRecord["state"];
  activity: Record<string, string>;
  seen: Record<string, number>;
  cursorOwners: Record<string, string>;
};

type LeaderDoc = {
  _id: string;
  holder: string;
  expiresAt: number;
};

type Env = { [key: string]: string | undefined };

const clients = new Map<string, Promise<MongoClient>>();

export function mongoUri(env: Env = process.env): string | null {
  const uri = env.MONGODB_URI?.trim();
  return uri ? uri : null;
}

export function mongoErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (!message || message.includes("mongodb") || message.includes("@") || message.includes("://")) {
    return "MongoDB request failed.";
  }
  return message;
}

function duplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: number }).code === 11000;
}

function asBoard(doc: BoardDoc): BoardRecord | null {
  const state = doc.state;
  if (typeof doc.revision !== "number" || !state || typeof state !== "object") return null;
  const room = state as BoardRecord["state"];
  if (!Array.isArray(room.tasks) || !Array.isArray(room.events) || !room.project) return null;
  const activity = doc.activity && typeof doc.activity === "object" ? (doc.activity as Record<string, string>) : {};
  const seen = doc.seen && typeof doc.seen === "object" ? (doc.seen as Record<string, number>) : {};
  const cursorOwners =
    doc.cursorOwners && typeof doc.cursorOwners === "object" ? (doc.cursorOwners as Record<string, string>) : {};
  return { revision: doc.revision, state: room, activity, seen, cursorOwners };
}

function clientFor(uri: string): Promise<MongoClient> {
  const existing = clients.get(uri);
  if (existing) return existing;
  const connecting = new MongoClient(uri, { serverSelectionTimeoutMS: 8_000 }).connect();
  clients.set(uri, connecting);
  return connecting;
}

export function mongoShare(uri: string): ShareClient {
  const db = async () => (await clientFor(uri)).db(DB_NAME);

  return {
    async get() {
      const doc = await (await db()).collection<BoardDoc>("boards").findOne({ _id: BOARD_ID });
      return doc ? asBoard(doc) : null;
    },
    async compareAndSet(expectedRevision, record) {
      const collection = (await db()).collection<BoardDoc>("boards");
      try {
        const updated = await collection.findOneAndUpdate(
          { _id: BOARD_ID, revision: expectedRevision - 1 },
          {
            $set: {
              revision: record.revision,
              state: record.state,
              activity: record.activity,
              seen: record.seen,
              cursorOwners: record.cursorOwners,
            },
          },
          { upsert: expectedRevision === 1, returnDocument: "after" },
        );
        const board = updated ? asBoard(updated) : null;
        if (board) return board;
      } catch (error) {
        if (!duplicateKey(error)) throw new Error(mongoErrorMessage(error));
      }
      const current = await collection.findOne({ _id: BOARD_ID });
      const board = current ? asBoard(current) : null;
      return board ?? record;
    },
    async claimLeader(id) {
      const now = Date.now();
      const collection = (await db()).collection<LeaderDoc>("leaders");
      const updated = await collection.findOneAndUpdate(
        { _id: LEADER_ID, $or: [{ holder: id }, { expiresAt: { $lte: now } }] },
        { $set: { holder: id, expiresAt: now + LEASE_MS } },
        { returnDocument: "after" },
      );
      if (updated?.holder === id) return true;
      try {
        await collection.insertOne({ _id: LEADER_ID, holder: id, expiresAt: now + LEASE_MS });
        return true;
      } catch (error) {
        if (duplicateKey(error)) return false;
        throw new Error(mongoErrorMessage(error));
      }
    },
  };
}
