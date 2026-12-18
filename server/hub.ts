import { randomUUID } from "node:crypto";
import { bootRoom } from "./boot.ts";
import type { Room } from "./room.ts";
import { attachBoardShare, redisRestShare, shareConfig, type BoardLink } from "./share.ts";

type Slot = {
  room: Room;
  link: BoardLink | null;
};

const KEY = "__zelezoRoom";

type GlobalWithRoom = typeof globalThis & { [KEY]?: Slot };

function every(ms: number, fn: () => void): void {
  const timer = setInterval(fn, ms);
  timer.unref();
}

async function keepShared(room: Room, link: BoardLink, client: ReturnType<typeof redisRestShare>): Promise<void> {
  const id = randomUUID();
  let started = false;

  const claim = async () => {
    if (!client.claimLeader || started) return;
    const won = await client.claimLeader(id);
    if (!won || started) return;
    await link.ready();
    started = true;
    room.start();
  };

  try {
    await link.ready();
    await claim();
  } catch (error) {
    console.error("Room sync failed.", error instanceof Error ? error.message : "unknown");
    if (!started) {
      started = true;
      room.start();
    }
  }

  every(4000, () => {
    void claim().catch((error: unknown) => {
      console.error("Room sync failed.", error instanceof Error ? error.message : "unknown");
    });
  });
  every(1000, () => {
    void link.pull().catch((error: unknown) => {
      console.error("Room sync failed.", error instanceof Error ? error.message : "unknown");
    });
  });
  every(5000, () => {
    if (room.hasSeat()) room.touch();
  });
}

let opening: Promise<Slot> | null = null;

async function openSlot(): Promise<Slot> {
  const root = globalThis as GlobalWithRoom;
  const existing = root[KEY];
  if (existing) return existing;

  const config = shareConfig();
  const room = await bootRoom(process.env, { autostart: !config });
  room.watchCursor();
  const created: Slot = { room, link: null };
  root[KEY] = created;

  if (config) {
    const client = redisRestShare(config);
    const link = attachBoardShare(room, client);
    created.link = link;
    void keepShared(room, link, client);
  }

  return created;
}

function slot(): Slot {
  const existing = (globalThis as GlobalWithRoom)[KEY];
  if (!existing) throw new Error("Room is not ready.");
  return existing;
}

export async function readyRoom(): Promise<Room> {
  opening ??= openSlot();
  return (await opening).room;
}

export function getRoom(): Room {
  return slot().room;
}

export function beforeRoomCommand(): Promise<void> {
  const link = slot().link;
  return link ? link.beforeCommand() : Promise.resolve();
}
