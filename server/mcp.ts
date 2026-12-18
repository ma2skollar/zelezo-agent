import type { IncomingMessage, ServerResponse } from "node:http";
import type { TaskStatus } from "../lib/domain/types.ts";
import type { Room } from "./room.ts";

const statuses = new Set<TaskStatus>(["up_next", "in_progress", "needs_input", "done"]);

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function bearer(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim();
}

const tools = [
  { name: "list_tasks", description: "List tasks on the project board.", inputSchema: { type: "object", properties: { status: { type: "string" } } } },
  { name: "get_task_context", description: "Read one task, its open questions, and recent updates.", inputSchema: { type: "object", properties: { taskId: { type: "string" } }, required: ["taskId"] } },
  { name: "bind_task", description: "Bind this token to a task.", inputSchema: { type: "object", properties: { taskId: { type: "string" } }, required: ["taskId"] } },
  { name: "post_update", description: "Post a progress update the team can see.", inputSchema: { type: "object", properties: { taskId: { type: "string" }, body: { type: "string" } }, required: ["taskId", "body"] } },
  { name: "set_status", description: "Move a task to up_next, in_progress, needs_input, or done.", inputSchema: { type: "object", properties: { taskId: { type: "string" }, status: { type: "string" } }, required: ["taskId", "status"] } },
  { name: "ask_team", description: "Ask the team a question and optionally wait for the answer.", inputSchema: { type: "object", properties: { taskId: { type: "string" }, body: { type: "string" }, choices: { type: "array", items: { type: "string" } }, waitMs: { type: "number" } }, required: ["taskId", "body", "choices"] } },
  { name: "get_answer", description: "Read the answer for a question, if one has been sent.", inputSchema: { type: "object", properties: { questionId: { type: "string" } }, required: ["questionId"] } },
];

export async function handleMcp(req: IncomingMessage, res: ServerResponse, room: Room): Promise<void> {
  if ((req.method || "GET") !== "POST") {
    sendJson(res, 405, { jsonrpc: "2.0", error: { code: -32000, message: "POST JSON-RPC to /mcp." } });
    return;
  }
  const raw = bearer(req);
  const token = raw ? room.findToken(raw) : null;
  if (!token || !token.scopes.includes("mcp")) {
    sendJson(res, 401, { jsonrpc: "2.0", error: { code: -32001, message: "Send a token with the mcp scope." } });
    return;
  }

  let payload: unknown;
  try {
    payload = await readJson(req);
  } catch {
    sendJson(res, 400, { jsonrpc: "2.0", error: { code: -32700, message: "Unreadable JSON." } });
    return;
  }
  const message = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const id = message.id ?? null;
  const method = typeof message.method === "string" ? message.method : "";
  const params = message.params && typeof message.params === "object" ? (message.params as Record<string, unknown>) : {};

  if (method === "notifications/initialized" || method.startsWith("notifications/")) {
    res.writeHead(202);
    res.end();
    return;
  }

  const result = await callTool(method, params, room, token.personId, token.id);
  if ("error" in result && result.error) {
    sendJson(res, 200, { jsonrpc: "2.0", id, error: result.error });
    return;
  }
  sendJson(res, 200, { jsonrpc: "2.0", id, result: result.result });
}

async function callTool(
  method: string,
  params: Record<string, unknown>,
  room: Room,
  personId: string,
  tokenId: string,
): Promise<{ result?: unknown; error?: { code: number; message: string } }> {
  if (method === "initialize") {
    return {
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "zelezo", version: "0.1.0" },
      },
    };
  }
  if (method === "tools/list") return { result: { tools } };
  if (method !== "tools/call") return { error: { code: -32601, message: "Method not found." } };

  const name = typeof params.name === "string" ? params.name : "";
  const args = params.arguments && typeof params.arguments === "object" ? (params.arguments as Record<string, unknown>) : {};
  const text = await runTool(name, args, room, personId, tokenId);
  if ("error" in text) return { error: { code: -32000, message: text.error } };
  return { result: { content: [{ type: "text", text: JSON.stringify(text.value) }], isError: false } };
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
  room: Room,
  personId: string,
  tokenId: string,
): Promise<{ value: unknown } | { error: string }> {
  const snapshot = room.snapshot();
  if (name === "list_tasks") {
    const status = typeof args.status === "string" ? args.status : "";
    const tasks = snapshot.tasks.filter((task) => !status || task.status === status);
    return { value: tasks };
  }
  if (name === "get_task_context") {
    const taskId = String(args.taskId ?? "");
    const task = snapshot.tasks.find((item) => item.id === taskId);
    if (!task) return { error: "That task is not on the board." };
    return {
      value: {
        project: snapshot.project,
        task,
        questions: snapshot.questions.filter((question) => question.taskId === taskId),
        sessions: snapshot.sessions.filter((session) => session.taskId === taskId),
        updates: snapshot.events.filter((event) => event.taskId === taskId).slice(-12),
      },
    };
  }
  if (name === "bind_task") {
    const result = room.bindToken(tokenId, String(args.taskId ?? ""));
    return result.ok ? { value: { ok: true, taskId: args.taskId } } : { error: result.message };
  }
  if (name === "post_update") {
    const result = room.postUpdate(personId, String(args.taskId ?? ""), String(args.body ?? ""));
    return result.ok ? { value: { ok: true } } : { error: result.message };
  }
  if (name === "set_status") {
    const status = String(args.status ?? "") as TaskStatus;
    if (!statuses.has(status)) return { error: "Unknown status." };
    const result = room.setExternalStatus(personId, String(args.taskId ?? ""), status);
    return result.ok ? { value: { ok: true } } : { error: result.message };
  }
  if (name === "ask_team") {
    const choices = Array.isArray(args.choices) ? args.choices.filter((item): item is string => typeof item === "string") : [];
    const asked = room.askTeam(personId, String(args.taskId ?? ""), String(args.body ?? ""), choices);
    if (!asked.ok || !asked.questionId) return { error: asked.ok ? "The question was not created." : asked.message };
    const waitMs = typeof args.waitMs === "number" ? Math.max(0, Math.min(args.waitMs, 15 * 60 * 1000)) : 0;
    if (waitMs === 0) return { value: { questionId: asked.questionId, status: "open" } };
    const answer = await room.waitForAnswer(asked.questionId, waitMs);
    return { value: { questionId: asked.questionId, status: answer ? "answered" : "open", answer } };
  }
  if (name === "get_answer") {
    const question = snapshot.questions.find((item) => item.id === String(args.questionId ?? ""));
    if (!question) return { error: "That question is not in the room." };
    return { value: { questionId: question.id, status: question.answer ? "answered" : "open", answer: question.answer } };
  }
  return { error: "Unknown tool." };
}
