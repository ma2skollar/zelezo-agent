import type { IncomingMessage, ServerResponse } from "node:http";
import { providerCatalog } from "../lib/domain/providers.ts";
import type { TokenScope, TurnRole } from "../lib/domain/types.ts";
import { viewFor } from "../lib/domain/view.ts";
import { currentSession } from "./auth/session.ts";
import { forwardChat, splitModel, taskTag, type ChatMessage } from "./llm-proxy.ts";
import { handleMcp } from "./mcp.ts";
import type { Room } from "./room.ts";

const scopes: TokenScope[] = ["mcp", "proxy", "ingest", "read"];
const roles = new Set<TurnRole>(["system", "user", "assistant", "tool"]);

type Actor = { personId: string; tokenId: string | null; scopes: TokenScope[] };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text) return {};
  return JSON.parse(text);
}

function bearer(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim();
}

async function actorFrom(request: Request, room: Room, required?: TokenScope): Promise<Actor | { error: string; status: number }> {
  const raw = bearer(request);
  if (raw) {
    const token = room.findToken(raw);
    if (!token) return { error: "That token is not active.", status: 401 };
    if (required && !token.scopes.includes(required)) return { error: "That token cannot do this.", status: 403 };
    return { personId: token.personId, tokenId: token.id, scopes: token.scopes };
  }
  const session = await currentSession(request.headers.get("cookie"));
  if (!session || !room.snapshot().people.some((person) => person.id === session.personId)) {
    return { error: "Sign in.", status: 401 };
  }
  if (required && required !== "read") return { error: "Send a personal access token.", status: 401 };
  return { personId: session.personId, tokenId: null, scopes: ["read"] };
}

function messagesOf(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    if (typeof record.role !== "string") return [];
    return [{ role: record.role, content: record.content ?? "", ...record } as ChatMessage];
  });
}

function pageLimit(url: URL, fallback: number): { limit: number; before?: string } {
  const raw = Number(url.searchParams.get("limit") ?? fallback);
  const limit = Number.isFinite(raw) ? Math.min(Math.max(Math.floor(raw), 1), 500) : fallback;
  const before = url.searchParams.get("before") ?? undefined;
  return before ? { limit, before } : { limit };
}

export async function dispatch(request: Request, room: Room): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method || "GET";

  if (path === "/mcp") return handleMcp(request, room);

  const agentConversation = path.match(/^\/api\/agents\/([^/]+)\/conversation$/);
  const taskTranscript = path.match(/^\/api\/tasks\/([^/]+)\/transcript$/);
  const personTranscript = path.match(/^\/api\/people\/([^/]+)\/transcript$/);
  const sessionDetail = path.match(/^\/api\/sessions\/([^/]+)$/);
  const credentialId = path.match(/^\/api\/credentials\/([^/]+)$/);
  const tokenId = path.match(/^\/api\/tokens\/([^/]+)$/);
  const ingestEnd = path.match(/^\/api\/ingest\/sessions\/([^/]+)\/end$/);
  const proxyTask = path.match(/^\/api\/proxy\/v1\/t\/([^/]+)\/chat\/completions$/);
  const proxyChat = path === "/api/proxy/v1/chat/completions";
  const proxyModels = path === "/api/proxy/v1/models";

  try {
    if (method === "GET" && path === "/api/room") {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      return json(200, viewFor(room.snapshot(), actor.personId));
    }

    if (method === "GET" && path === "/api/credentials") {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      return json(200, { credentials: viewFor(room.snapshot(), actor.personId).credentials });
    }

    if (method === "POST" && path === "/api/credentials") {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const body = (await readJson(request)) as Record<string, unknown>;
      const result = room.saveCredential(actor.personId, {
        provider: String(body.provider ?? ""),
        apiKey: String(body.apiKey ?? ""),
        defaultModel: String(body.defaultModel ?? ""),
        label: typeof body.label === "string" ? body.label : undefined,
        baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : undefined,
        shared: body.shared === true,
      });
      return json(result.ok ? 200 : 400, result.ok ? { ok: true } : { error: result.message });
    }

    if (method === "DELETE" && credentialId?.[1]) {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const result = room.revokeCredential(actor.personId, decodeURIComponent(credentialId[1]));
      return json(result.ok ? 200 : 400, result.ok ? { ok: true } : { error: result.message });
    }

    if (method === "POST" && path === "/api/tokens") {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const body = (await readJson(request)) as Record<string, unknown>;
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const requested = Array.isArray(body.scopes)
        ? body.scopes.filter((item): item is TokenScope => scopes.includes(item as TokenScope))
        : [];
      if (!name || requested.length === 0) return json(400, { error: "Name the token and choose at least one scope." });
      const issued = room.mintToken(actor.personId, name, requested, typeof body.taskId === "string" ? body.taskId : null);
      return json(200, issued);
    }

    if (method === "DELETE" && tokenId?.[1]) {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const result = room.revokeToken(actor.personId, decodeURIComponent(tokenId[1]));
      return json(result.ok ? 200 : 400, result.ok ? { ok: true } : { error: result.message });
    }

    if (method === "GET" && agentConversation?.[1]) {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const result = await room.agentConversation(actor.personId, decodeURIComponent(agentConversation[1]));
      return json(result.ok ? 200 : 400, result.ok ? { messages: result.messages } : { error: result.message });
    }

    if (method === "GET" && taskTranscript?.[1]) {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const taskId = decodeURIComponent(taskTranscript[1]);
      if (!room.canReadTask(actor.personId, taskId)) return json(403, { error: "You cannot read that task." });
      const page = await room.listTurns({ taskId, ...pageLimit(url, 100) });
      const sessions = room.snapshot().sessions.filter((session) => session.taskId === taskId);
      return json(200, { taskId, sessions, turns: page.turns, nextCursor: page.nextCursor });
    }

    if (method === "GET" && personTranscript?.[1]) {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const personId = decodeURIComponent(personTranscript[1]);
      if (!room.canReadPerson(actor.personId, personId)) return json(403, { error: "You cannot read that log." });
      const page = await room.listTurns({ personId, ...pageLimit(url, 100) });
      return json(200, { personId, turns: page.turns, nextCursor: page.nextCursor });
    }

    if (method === "GET" && sessionDetail?.[1] && path.startsWith("/api/sessions/")) {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const sessionId = decodeURIComponent(sessionDetail[1]);
      const session = room.snapshot().sessions.find((item) => item.id === sessionId);
      if (!session) return json(404, { error: "That session is not in the room." });
      if (!room.canReadTask(actor.personId, session.taskId) && !room.canReadPerson(actor.personId, session.personId)) {
        return json(403, { error: "You cannot read that session." });
      }
      const page = await room.listTurns({ sessionId, ...pageLimit(url, 200) });
      return json(200, { session, turns: page.turns, nextCursor: page.nextCursor });
    }

    if (method === "POST" && path === "/api/sessions") {
      const actor = await actorFrom(request, room, "read");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const body = (await readJson(request)) as Record<string, unknown>;
      const taskId = String(body.taskId ?? "");
      if (body.source === "declared" || typeof body.credentialId !== "string" || body.credentialId.length === 0) {
        if (body.source !== "declared") return json(400, { error: "Save a model key, or start a declared session." });
        const result = room.declareSession(
          actor.personId,
          taskId,
          typeof body.provider === "string" ? body.provider : "external",
          typeof body.model === "string" ? body.model : "external",
        );
        return json(result.ok ? 200 : 400, result.ok ? { ok: true, sessionId: result.sessionId } : { error: result.message });
      }
      const result = room.startAgent(
        actor.personId,
        taskId,
        body.credentialId,
        typeof body.model === "string" ? body.model : undefined,
      );
      return json(result.ok ? 200 : 400, result.ok ? { ok: true } : { error: result.message });
    }

    if (method === "POST" && path === "/api/ingest/turns") {
      const actor = await actorFrom(request, room, "ingest");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const body = (await readJson(request)) as Record<string, unknown>;
      const turns = Array.isArray(body.turns)
        ? body.turns.flatMap((item) => {
            if (!item || typeof item !== "object") return [];
            const record = item as Record<string, unknown>;
            if (!roles.has(record.role as TurnRole) || typeof record.content !== "string") return [];
            return [
              {
                role: record.role as TurnRole,
                content: record.content,
                toolName: typeof record.toolName === "string" ? record.toolName : null,
                toolCallId: typeof record.toolCallId === "string" ? record.toolCallId : null,
                toolArgs: record.toolArgs ?? null,
                toolResult: record.toolResult ?? null,
              },
            ];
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
      return json(result.ok ? 200 : 400, result);
    }

    if (method === "POST" && ingestEnd?.[1]) {
      const actor = await actorFrom(request, room, "ingest");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const result = room.endSession(actor.personId, decodeURIComponent(ingestEnd[1]));
      return json(result.ok ? 200 : 400, result.ok ? { ok: true } : { error: result.message });
    }

    if (method === "GET" && proxyModels) {
      const actor = await actorFrom(request, room, "proxy");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const owned = room.snapshot().credentials.filter((item) => item.ownerPersonId === null || item.ownerPersonId === actor.personId);
      return json(200, {
        object: "list",
        data: [
          ...providerCatalog.map((provider) => ({ id: `${provider.id}:${provider.defaultModel}`, owned_by: provider.label })),
          ...owned.map((item) => ({ id: `${item.provider}:${item.defaultModel}`, owned_by: item.label })),
        ],
      });
    }

    if ((method === "POST" && proxyChat) || (method === "POST" && proxyTask?.[1])) {
      const actor = await actorFrom(request, room, "proxy");
      if ("error" in actor) return json(actor.status, { error: actor.error });
      const body = (await readJson(request)) as Record<string, unknown>;
      const messages = messagesOf(body.messages);
      const headerTask = request.headers.get("x-zelezo-task-id");
      const headerCredential = request.headers.get("x-zelezo-credential");
      const token = actor.tokenId ? room.snapshot().tokens.find((item) => item.id === actor.tokenId) : undefined;
      const taskId =
        (proxyTask?.[1] ? decodeURIComponent(proxyTask[1]) : null) ||
        headerTask ||
        token?.activeTaskId ||
        room.activeTaskFor(actor.personId) ||
        taskTag(messages);
      if (!taskId) return json(400, { error: "Bind a task, or call /v1/t/:taskId/chat/completions." });
      return finishProxy(room, actor, body, messages, taskId, headerCredential, body.stream === true);
    }
  } catch (error) {
    const message = error instanceof SyntaxError ? "Unreadable JSON." : error instanceof Error ? error.message : "Request failed.";
    return json(400, { error: message });
  }

  return null;
}

async function finishProxy(
  room: Room,
  actor: Actor,
  body: Record<string, unknown>,
  messages: ChatMessage[],
  taskId: string,
  headerCredential: string | null,
  wantsStream: boolean,
): Promise<Response> {
  if (!room.snapshot().tasks.some((task) => task.id === taskId)) return json(404, { error: "That task is not on the board." });
  if (!room.canReadTask(actor.personId, taskId)) return json(403, { error: "You cannot run that task." });
  const parsed = splitModel(typeof body.model === "string" ? body.model : "");
  const credentials = room.snapshot().credentials.filter((item) => item.ownerPersonId === null || item.ownerPersonId === actor.personId);
  const credential =
    credentials.find((item) => item.id === (headerCredential ?? "")) ||
    credentials.find((item) => parsed.provider && item.provider === parsed.provider) ||
    credentials[0];
  if (!credential) return json(400, { error: "Save a provider key before using the proxy." });
  const provider = parsed.provider ?? (providerCatalog.find((item) => item.id === credential.provider)?.id ?? null);
  if (!provider) return json(400, { error: "Name the model as provider:model-id." });
  const secret = room.openCredential(credential.id);
  if (!secret) return json(400, { error: "That key could not be opened." });
  const model = parsed.model || credential.defaultModel;
  const forwarded = await forwardChat({
    provider,
    apiKey: secret,
    baseUrl: credential.baseUrl,
    model,
    messages,
    stream: wantsStream,
  });
  const record = async (final: Awaited<typeof forwarded.finished>) => {
    await room.recordProxy({
      personId: actor.personId,
      taskId,
      provider,
      model,
      messages,
      assistantText: final.assistantText,
      inputTokens: final.inputTokens,
      outputTokens: final.outputTokens,
      toolTurns: final.toolTurns,
    });
  };
  if (forwarded.stream) {
    void forwarded.finished.then(record).catch((error: unknown) => {
      console.error("Proxy transcript failed", error instanceof Error ? error.message : "unknown");
    });
    return new Response(forwarded.stream, {
      status: forwarded.status,
      headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
    });
  }
  const final = await forwarded.finished;
  await record(final);
  return json(forwarded.status, forwarded.json);
}

function roomHandles(path: string): boolean {
  if (path === "/mcp") return true;
  if (path === "/api/room" || path === "/api/credentials" || path === "/api/tokens" || path === "/api/sessions") return true;
  if (path.startsWith("/api/credentials/") || path.startsWith("/api/tokens/") || path.startsWith("/api/sessions/")) return true;
  if (path.startsWith("/api/agents/") && path.endsWith("/conversation")) return true;
  if (path.startsWith("/api/tasks/") && path.endsWith("/transcript")) return true;
  if (path.startsWith("/api/people/") && path.endsWith("/transcript")) return true;
  if (path.startsWith("/api/ingest/") || path.startsWith("/api/proxy/")) return true;
  return false;
}

export async function handleApi(req: IncomingMessage, res: ServerResponse, room: Room): Promise<boolean> {
  const path = (req.url ?? "/").split("?")[0] ?? "/";
  if (!roomHandles(path)) return false;
  const request = await nodeRequest(req);
  const response = await dispatch(request, room);
  if (!response) return false;
  await writeNodeResponse(res, response);
  return true;
}

async function nodeRequest(req: IncomingMessage): Promise<Request> {
  const host = req.headers.host ?? "localhost";
  const url = new URL(req.url || "/", `http://${host}`);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value == null) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else headers.set(key, value);
  }
  const method = req.method || "GET";
  if (method === "GET" || method === "HEAD") return new Request(url, { method, headers });
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return new Request(url, { method, headers, body: Buffer.concat(chunks) });
}

async function writeNodeResponse(res: ServerResponse, response: Response): Promise<void> {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  res.writeHead(response.status, headers);
  if (!response.body) {
    res.end();
    return;
  }
  const reader = response.body.getReader();
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    res.write(step.value);
  }
  res.end();
}
