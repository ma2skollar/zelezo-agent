import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import next from "next";
import { handleApi } from "./api.ts";
import { currentSession } from "./auth/session.ts";
import { appJwt } from "./auth/github.ts";
import { readyRoom } from "./hub.ts";
import { loadLocalEnv } from "./load-env.ts";
import { attachRealtime } from "./realtime.ts";

loadLocalEnv();

function option(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) return undefined;
  return value;
}

const port = Number(option("--port") ?? process.env.PORT ?? 3000);
const hostname = option("--hostname") ?? "0.0.0.0";

if (!Number.isInteger(port) || port < 1) {
  console.error("Port must be a positive integer.");
  process.exit(1);
}

const dev = process.env.NODE_ENV !== "production";
const room = await readyRoom();
if (!process.env.ZELEZO_SECRET_KEY) {
  console.warn("ZELEZO_SECRET_KEY is unset. Saved model keys will not reopen after a restart.");
}
if (process.env.GITHUB_APP_PRIVATE_KEY) {
  try {
    if (!appJwt()) console.warn("GITHUB_APP_PRIVATE_KEY is set, but GITHUB_APP_ID is missing or the key could not be read.");
  } catch {
    console.warn("GITHUB_APP_PRIVATE_KEY is set, but the PEM could not be read.");
  }
}

let handleRequest: (req: IncomingMessage, res: ServerResponse) => Promise<void> = async (_req, res) => {
  res.statusCode = 503;
  res.end("Starting");
};

const server = createServer((req, res) => {
  void handleRequest(req, res).catch((error: unknown) => {
    console.error(error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end("Internal error");
    }
  });
});

const app = next({ dev, hostname, port, httpServer: server, turbopack: dev });
const handle = app.getRequestHandler();
attachRealtime(server, room, {
  open: async (request) => {
    const session = await currentSession(request.headers.cookie ?? null);
    if (!session || !room.snapshot().people.some((person) => person.id === session.personId)) return null;
    return { personId: session.personId };
  },
});

handleRequest = async (req, res) => {
  if (await handleApi(req, res, room)) return;
  await handle(req, res);
};

await app.prepare();
await new Promise<void>((resolve) => {
  server.listen(port, hostname, resolve);
});

const shownHost = hostname === "0.0.0.0" ? "localhost" : hostname;
console.log(`zelezo room at http://${shownHost}:${port}`);
console.log("Agents appear only after a developer connects a Cursor API key (Live from Cursor).");
console.log(process.env.MONGODB_URI ? "Room storage is MongoDB." : "Room storage is in memory. The board starts empty.");
