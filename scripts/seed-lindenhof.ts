import { initialRoom } from "../lib/domain/seed.ts";
import { loadLocalEnv } from "../server/load-env.ts";
import { createMongoStore, mongoDb } from "../server/mongo-store.ts";

const DOCUMENT_COLLECTIONS = ["users", "tasks", "projects"] as const;

export function shouldReplace(counts: { events: number; tasks: number; people: number }, force: boolean): boolean {
  if (force) return true;
  return counts.events === 0 && counts.tasks === 0 && counts.people === 0;
}

async function main(): Promise<void> {
  loadLocalEnv();
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    console.error("Set MONGODB_URI before seeding.");
    process.exit(1);
  }
  const force = process.argv.includes("--force");
  const store = await createMongoStore(uri);
  const [events, tasks, people] = await Promise.all([store.loadEvents(), store.loadTasks(), store.loadPeople()]);
  const counts = { events: events.length, tasks: tasks.length, people: people.length };
  if (!shouldReplace(counts, force)) {
    console.error("This project already has data. Re-run with --force to replace the board with the Lindenhof sample.");
    process.exit(1);
  }
  if (force) {
    const db = await mongoDb(uri);
    await Promise.all(DOCUMENT_COLLECTIONS.map((name) => db.collection(name).deleteMany({})));
  }
  const room = initialRoom();
  await store.saveProject(room.project);
  await store.savePeople(room.people);
  await store.saveTasks(room.tasks);
  for (const event of room.events) await store.appendEvent(event);
  console.log(
    `Wrote the Lindenhof sample into project ${room.project.id}: ${room.events.length} events, ${room.tasks.length} tasks, ${room.people.length} people.`,
  );
  process.exit(0);
}

const entry = process.argv[1]?.replace(/\\/g, "/");
if (entry?.endsWith("scripts/seed-lindenhof.ts") || entry?.endsWith("scripts/seed-lindenhof.js")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Seed failed.");
    process.exit(1);
  });
}
