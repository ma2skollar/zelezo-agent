import type { IncomingMessage, ServerResponse } from "node:http";
import { providerCatalog } from "../lib/domain/providers.ts";
import type { TokenScope, TurnRole } from "../lib/domain/types.ts";
import { forwardChat, splitModel, taskTag, type ChatMessage } from "./llm-proxy.ts";
import { handleMcp } from "./mcp.ts";
import type { Room } from "./room.ts";

const scopes: TokenScope[] = ["mcp", "proxy", "ingest", "read"];
const roles = new Set<TurnRole>(["system", "user", "assistant", "tool"]);

type Actor = { personId: string; tokenId: string | null; scopes: TokenScope[] };

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage, limit = 1_000_000): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw new Error("That body is too large.");
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function bearer(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim();
}

function actorFrom(req: IncomingMessage, room: Room, required?: TokenScope): Actor | { error: string; status: number } {
  const raw = bearer(req);
  if (raw) {
    const token = room.findToken(raw);
    if (!token) return { error: "That token is not active.", status: 401 };
    if (required && !token.scopes.includes(required)) return { error: "That token cannot do this.", status: 403 };
    return { personId: token.personId, tokenId: token.id, scopes: token.scopes };
  }
  if (required && required !== "read") return { error: "Send a personal access token.", status: 401 };
  const header = req.headers["x-zelezo-person"];
  const personId = Array.isArray(header) ? header[0] : header;
  if (!personId || !room.snapshot().people.some((person) => person.id === personId)) {
    return { error: "Pick a seat or send a token.", status: 401 };
  }
  return { personId, tokenId: null, scopes: ["read"] };
}

function messagesOf(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    if (typeof record.role !== "string") return [];
    return [{ role: record.role, content: record.content ?? "" }];
  });
}

export async function handleApi(req: IncomingMessage, res: ServerResponse, room: Room): Promise<boolean> {
  const url = new URL(req.url || "/", "http://localhost");
  const path = url.pathname;
  const method = req.method || "GET";

  if (path === "/mcp") {
    await handleMcp(req, res, room);
    return true;
  }

  const taskTranscript = path.match(/^\/api\/tasks\/([^/]+)\/transcript$/);
  const personTranscript = path.match(/^\/api\/people\/([^/]+)\/transcript$/);
  const sessionDetail = path.match(/^\/api\/sessions\/([^/]+)$/);
  const credentialId = path.match(/^\/api\/credentials\/([^/]+)$/);
  const ingestEnd = path.match(/^\/api\/ingest\/sessions\/([^/]+)\/end$/);
  const proxyTask = path.match(/^\/api\/proxy\/v1\/t\/([^/]+)\/chat\/completions$/);
  const proxyChat = path === "/api/proxy/v1/chat/completions";
  const proxyModels = path === "/api/proxy/v1/models";

  try {
    if (method === "GET" && path === "/api/room") {
      sendJson(res, 200, room.snapshot());
      return true;
    }

    if (method === "GET" && path === "/api/credentials") {
      const actor = actorFrom(req, room, "read");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      sendJson(res, 200, { credentials: room.snapshot().credentials });
      return true;
    }

    if (method === "POST" && path === "/api/credentials") {
      const actor = actorFrom(req, room, "read");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const body = (await readJson(req)) as Record<string, unknown>;
      const result = room.saveCredential(actor.personId, {
        provider: String(body.provider ?? ""),
        apiKey: String(body.apiKey ?? ""),
        defaultModel: String(body.defaultModel ?? ""),
        label: typeof body.label === "string" ? body.label : undefined,
        baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : undefined,
        shared: body.shared === true,
      });
      sendJson(res, result.ok ? 200 : 400, result.ok ? { ok: true } : { error: result.message });
      return true;
    }

    if (method === "DELETE" && credentialId?.[1]) {
      const actor = actorFrom(req, room, "read");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const result = room.revokeCredential(actor.personId, decodeURIComponent(credentialId[1]));
      sendJson(res, result.ok ? 200 : 400, result.ok ? { ok: true } : { error: result.message });
      return true;
    }

    if (method === "POST" && path === "/api/tokens") {
      const actor = actorFrom(req, room, "read");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const body = (await readJson(req)) as Record<string, unknown>;
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const requested = Array.isArray(body.scopes) ? body.scopes.filter((item): item is TokenScope => scopes.includes(item as TokenScope)) : [];
      if (!name || requested.length === 0) {
        sendJson(res, 400, { error: "Name the token and choose at least one scope." });
        return true;
      }
      const issued = room.mintToken(actor.personId, name, requested, typeof body.taskId === "string" ? body.taskId : null);
      sendJson(res, 200, issued);
      return true;
    }

    if (method === "GET" && taskTranscript?.[1]) {
      const actor = actorFrom(req, room, "read");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const taskId = decodeURIComponent(taskTranscript[1]);
      if (!room.canReadTask(actor.personId, taskId)) return sendJson(res, 403, { error: "You cannot read that task." }), true;
      const turns = await room.listTurns({ taskId, limit: 300 });
      const sessions = room.snapshot().sessions.filter((session) => session.taskId === taskId);
      sendJson(res, 200, { taskId, sessions, turns });
      return true;
    }

    if (method === "GET" && personTranscript?.[1]) {
      const actor = actorFrom(req, room, "read");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const personId = decodeURIComponent(personTranscript[1]);
      if (!room.canReadPerson(actor.personId, personId)) return sendJson(res, 403, { error: "You cannot read that log." }), true;
      const turns = await room.listTurns({ personId, limit: 300 });
      sendJson(res, 200, { personId, turns });
      return true;
    }

    if (method === "GET" && sessionDetail?.[1]) {
      const actor = actorFrom(req, room, "read");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const sessionId = decodeURIComponent(sessionDetail[1]);
      const session = room.snapshot().sessions.find((item) => item.id === sessionId);
      if (!session) return sendJson(res, 404, { error: "That session is not in the room." }), true;
      if (!room.canReadTask(actor.personId, session.taskId) && !room.canReadPerson(actor.personId, session.personId)) {
        return sendJson(res, 403, { error: "You cannot read that session." }), true;
      }
      const turns = await room.listTurns({ sessionId, limit: 400 });
      sendJson(res, 200, { session, turns });
      return true;
    }

    if (method === "POST" && path === "/api/sessions") {
      const actor = actorFrom(req, room, "read");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const body = (await readJson(req)) as Record<string, unknown>;
      const result = room.startAgent(
        actor.personId,
        String(body.taskId ?? ""),
        String(body.credentialId ?? ""),
        typeof body.model === "string" ? body.model : undefined,
      );
      sendJson(res, result.ok ? 200 : 400, result.ok ? { ok: true } : { error: result.message });
      return true;
    }

    if (method === "POST" && path === "/api/ingest/turns") {
      const actor = actorFrom(req, room, "ingest");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const body = (await readJson(req)) as Record<string, unknown>;
      const turns = Array.isArray(body.turns)
        ? body.turns.flatMap((item) => {
            if (!item || typeof item !== "object") return [];
            const record = item as Record<string, unknown>;
            if (!roles.has(record.role as TurnRole) || typeof record.content !== "string") return [];
            return [{ role: record.role as TurnRole, content: record.content }];
          })
        : [];
      const result = await room.recordIngest({
        personId: actor.personId,
        taskId: String(body.taskId ?? ""),
        provider: String(body.provider ?? "external"),
        model: String(body.model ?? "external"),
        sessionId: typeof body.sessionId === "string" ? body.sessionId : undefined,
        turns,
      });
      sendJson(res, result.ok ? 200 : 400, result);
      return true;
    }

    if (method === "POST" && ingestEnd?.[1]) {
      const actor = actorFrom(req, room, "ingest");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const result = room.endSession(actor.personId, decodeURIComponent(ingestEnd[1]));
      sendJson(res, result.ok ? 200 : 400, result.ok ? { ok: true } : { error: result.message });
      return true;
    }

    if (method === "GET" && proxyModels) {
      const actor = actorFrom(req, room, "proxy");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const owned = room.snapshot().credentials.filter((item) => item.ownerPersonId === null || item.ownerPersonId === actor.personId);
      sendJson(res, 200, {
        object: "list",
        data: [
          ...providerCatalog.map((provider) => ({ id: `${provider.id}:${provider.defaultModel}`, owned_by: provider.label })),
          ...owned.map((item) => ({ id: `${item.provider}:${item.defaultModel}`, owned_by: item.label })),
        ],
      });
      return true;
    }

    if ((method === "POST" && proxyChat) || (method === "POST" && proxyTask?.[1])) {
      const actor = actorFrom(req, room, "proxy");
      if ("error" in actor) return sendJson(res, actor.status, { error: actor.error }), true;
      const body = (await readJson(req)) as Record<string, unknown>;
      const messages = messagesOf(body.messages);
      const headerTask = req.headers["x-zelezo-task-id"];
      const headerCredential = req.headers["x-zelezo-credential"];
      const token = actor.tokenId ? room.snapshot().tokens.find((item) => item.id === actor.tokenId) : undefined;
      const taskId =
        (proxyTask?.[1] ? decodeURIComponent(proxyTask[1]) : null) ||
        (typeof headerTask === "string" ? headerTask : null) ||
        token?.activeTaskId ||
        room.activeTaskFor(actor.personId) ||
        taskTag(messages);
      if (!taskId) return sendJson(res, 400, { error: "Bind a task, or call /v1/t/:taskId/chat/completions." }), true;
      if (!room.snapshot().tasks.some((task) => task.id === taskId)) {
        return sendJson(res, 404, { error: "That task is not on the board." }), true;
      }
      if (!room.canReadTask(actor.personId, taskId)) return sendJson(res, 403, { error: "You cannot run that task." }), true;
      const parsed = splitModel(typeof body.model === "string" ? body.model : "");
      const credentialId = typeof headerCredential === "string" ? headerCredential : "";
      const credentials = room.snapshot().credentials.filter((item) => item.ownerPersonId === null || item.ownerPersonId === actor.personId);
      const credential =
        credentials.find((item) => item.id === credentialId) ||
        credentials.find((item) => parsed.provider && item.provider === parsed.provider) ||
        credentials[0];
      if (!credential) return sendJson(res, 400, { error: "Save a provider key before using the proxy." }), true;
      const provider = parsed.provider ?? (providerCatalog.find((item) => item.id === credential.provider)?.id ?? null);
      if (!provider) return sendJson(res, 400, { error: "Name the model as provider:model-id." }), true;
      const secret = room.openCredential(credential.id);
      if (!secret) return sendJson(res, 400, { error: "That key could not be opened." }), true;
      const model = parsed.model || credential.defaultModel;
      const forwarded = await forwardChat({
        provider,
        apiKey: secret,
        baseUrl: credential.baseUrl,
        model,
        messages,
      });
      await room.recordProxy({
        personId: actor.personId,
        taskId,
        provider,
        model,
        messages,
        assistantText: forwarded.assistantText,
        inputTokens: forwarded.inputTokens,
        outputTokens: forwarded.outputTokens,
      });
      sendJson(res, forwarded.status, forwarded.json);
      return true;
    }
  } catch (error) {
    const message = error instanceof SyntaxError ? "Unreadable JSON." : error instanceof Error ? error.message : "Request failed.";
    if (!res.headersSent) sendJson(res, 400, { error: message });
    return true;
  }

  return false;
}
