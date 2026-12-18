import { emptyRoom } from "../lib/domain/reduce.ts";
import type { Schedule } from "./bridges/types.ts";
import { openStore } from "./mongo-store.ts";
import { createRoom, type Room } from "./room.ts";
import { openSecret, resolveSecret } from "./secrets.ts";
import type { RoomStore } from "./store.ts";

type AppEnv = {
  MONGODB_URI?: string;
  XAI_API_KEY?: string;
  ZELEZO_SECRET_KEY?: string;
  [key: string]: string | undefined;
};

export async function bootRoom(
  env: AppEnv,
  options: { store?: RoomStore; secret?: string; autostart?: boolean; schedule?: Schedule; now?: () => string } = {},
): Promise<Room> {
  const store = options.store ?? (await openStore(env));
  const secret = options.secret ?? resolveSecret(env.ZELEZO_SECRET_KEY);
  const [events, sessions, credentials, tokens, people, project, sealedCursorKeys, cursorClaims] = await Promise.all([
    store.loadEvents(),
    store.loadSessions(),
    store.loadCredentials(),
    store.loadTokens(),
    store.loadPeople(),
    store.loadProject(),
    store.loadCursorKeys(),
    store.loadCursorClaims(),
  ]);
  const cursorKeys: Array<{ personId: string; apiKey: string }> = [];
  for (const sealed of sealedCursorKeys) {
    try {
      cursorKeys.push({ personId: sealed.personId, apiKey: openSecret(sealed, secret) });
    } catch (error) {
      console.error("Skipping a Cursor key that could not be opened.", error instanceof Error ? error.message : "unknown");
    }
  }
  const initial = emptyRoom();
  if (project) initial.project = project;
  if (people.length > 0) initial.people = people;
  const room = createRoom({
    autostart: options.autostart,
    schedule: options.schedule,
    now: options.now,
    env,
    store,
    secret,
    initial,
    replay: events.length > 0 ? events : undefined,
    sessions,
    credentials,
    tokens,
    cursorKeys,
    cursorClaims,
  });
  await room.flushed();
  return room;
}
