import type { RoomState } from "../lib/domain/types.ts";
import type { BoardRecord, Room } from "./room.ts";

const BOARD_KEY = "zelezo:lindenhof";
const LEADER_KEY = "zelezo:lindenhof:leader";

const COMPARE_AND_SET = `
local current = redis.call('GET', KEYS[1])
local expected = tonumber(ARGV[1])
local revision = 0
if current then
  local decoded = cjson.decode(current)
  if type(decoded.revision) == 'number' then
    revision = decoded.revision
  end
end
if revision ~= expected - 1 then
  return current
end
redis.call('SET', KEYS[1], ARGV[2])
return ARGV[2]
`;

export type ShareConfig = { url: string; token: string };

export type ShareClient = {
  get(): Promise<BoardRecord | null>;
  compareAndSet(expectedRevision: number, record: BoardRecord): Promise<BoardRecord>;
  claimLeader?: (id: string) => Promise<boolean>;
};

export type BoardLink = {
  ready(): Promise<void>;
  beforeCommand(): Promise<void>;
  pull(): Promise<void>;
  flushed(): Promise<void>;
  close(): void;
};

type Env = { [key: string]: string | undefined };

function pair(env: Env, urlName: string, tokenName: string): ShareConfig | null {
  const url = env[urlName]?.trim();
  const token = env[tokenName]?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

export function shareConfig(env: Env = process.env): ShareConfig | null {
  return pair(env, "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN") ?? pair(env, "KV_REST_API_URL", "KV_REST_API_TOKEN");
}

function isBoard(value: unknown): value is BoardRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as BoardRecord;
  const state = record.state as RoomState | undefined;
  return typeof record.revision === "number" && !!state && Array.isArray(state.tasks) && Array.isArray(state.events) && !!state.project;
}

function parseBoard(raw: string): BoardRecord | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isBoard(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function memoryShare(): ShareClient {
  let stored: BoardRecord | null = null;
  return {
    async get() {
      return stored ? structuredClone(stored) : null;
    },
    async compareAndSet(expectedRevision, record) {
      const current = stored?.revision ?? 0;
      if (current !== expectedRevision - 1) return stored ? structuredClone(stored) : record;
      stored = structuredClone(record);
      return structuredClone(stored);
    },
  };
}

async function command(config: ShareConfig, args: Array<string | number>): Promise<unknown> {
  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) throw new Error(`Redis responded ${response.status}`);
  const body = (await response.json()) as { result?: unknown; error?: string };
  if (body.error) throw new Error("Redis rejected the room write.");
  return body.result;
}

export function redisRestShare(config: ShareConfig): ShareClient {
  return {
    async get() {
      const result = await command(config, ["GET", BOARD_KEY]);
      if (typeof result !== "string") return null;
      return parseBoard(result);
    },
    async compareAndSet(expectedRevision, record) {
      const payload = JSON.stringify(record);
      try {
        const result = await command(config, ["EVAL", COMPARE_AND_SET, 1, BOARD_KEY, String(expectedRevision), payload]);
        if (typeof result !== "string") return record;
        return parseBoard(result) ?? record;
      } catch (error) {
        console.error("Room share failed.", error instanceof Error ? error.message : "unknown");
        await command(config, ["SET", BOARD_KEY, payload]);
        return record;
      }
    },
    async claimLeader(id) {
      const current = await command(config, ["GET", LEADER_KEY]);
      if (current === id) {
        await command(config, ["EXPIRE", LEADER_KEY, 12]);
        return true;
      }
      if (typeof current === "string" && current.length > 0) return false;
      const won = await command(config, ["SET", LEADER_KEY, id, "NX", "EX", 12]);
      return won === "OK";
    },
  };
}

export function attachBoardShare(room: Room, client: ShareClient): BoardLink {
  let revision = 0;
  let applying = false;
  let chain = Promise.resolve();

  async function pull(): Promise<void> {
    const remote = await client.get();
    if (!remote || remote.revision <= revision) return;
    applying = true;
    try {
      revision = remote.revision;
      room.replaceBoard(remote.state, remote.activity, remote.seen, remote.cursorOwners ?? {}, remote.tokenSpend);
    } finally {
      applying = false;
    }
  }

  async function push(): Promise<void> {
    const record = room.boardRecord(revision + 1);
    const stored = await client.compareAndSet(revision + 1, record);
    if (stored.revision === revision + 1) {
      revision = stored.revision;
      return;
    }
    if (stored.revision <= revision) return;
    applying = true;
    try {
      revision = stored.revision;
      room.replaceBoard(stored.state, stored.activity, stored.seen, stored.cursorOwners ?? {}, stored.tokenSpend);
    } finally {
      applying = false;
    }
  }

  function enqueue(): void {
    if (applying) return;
    chain = chain.then(() => push()).catch((error: unknown) => {
      console.error("Room share failed.", error instanceof Error ? error.message : "unknown");
    });
  }

  const unsubscribe = room.subscribe(() => enqueue());
  room.setBoardRefresh(async () => {
    await chain;
    await pull();
  });

  return {
    ready: pull,
    async beforeCommand() {
      await chain;
      await pull();
    },
    async pull() {
      await chain;
      await pull();
    },
    flushed() {
      return chain;
    },
    close() {
      room.setBoardRefresh(null);
      unsubscribe();
    },
  };
}
