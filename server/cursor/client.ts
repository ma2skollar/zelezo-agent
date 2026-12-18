/**
 * Cursor Cloud Agents API (public beta).
 * Docs: https://cursor.com/docs/cloud-agent/api/endpoints
 * Auth: Basic with API key as username (empty password), or Bearer.
 */

export type CursorAgentStatus = "ACTIVE" | "IDLE" | "ARCHIVED" | string;

export type CursorRunStatus =
  | "CREATING"
  | "RUNNING"
  | "WAITING_FOR_BACKGROUND_WORK"
  | "FINISHED"
  | "ERROR"
  | "CANCELLED"
  | "EXPIRED"
  | string;

export type CursorAgentListItem = {
  id: string;
  name: string;
  status: CursorAgentStatus;
  url: string;
  createdAt: string;
  updatedAt: string;
  latestRunId?: string | null;
};

export type CursorRun = {
  id: string;
  agentId: string;
  status: CursorRunStatus;
  createdAt: string;
  updatedAt: string;
  durationMs?: number;
};

export type CursorTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
};

export type CursorAgentUsage = {
  totalUsage: CursorTokenUsage;
  runs: Array<{ id: string; usageUuid?: string; usage: CursorTokenUsage }>;
};

export type CreateCursorAgentInput = {
  prompt: string;
  name?: string;
  repositoryUrl?: string | null;
  startingRef?: string | null;
};

export type CreateCursorAgentResult = {
  agent: CursorAgentListItem;
  run: CursorRun | null;
};

export type LiveCursorAgent = {
  id: string;
  name: string;
  status: CursorAgentStatus;
  url: string;
  createdAt: string;
  updatedAt: string;
  latestRunId: string | null;
  runStatus: CursorRunStatus | null;
  runUpdatedAt: string | null;
  ownerId: string | null;
};

export type CursorClient = {
  listAgents: (limit?: number) => Promise<CursorAgentListItem[]>;
  getRun: (agentId: string, runId: string) => Promise<CursorRun | null>;
  createAgent: (input: CreateCursorAgentInput) => Promise<CreateCursorAgentResult>;
  createRun: (agentId: string, prompt: string, delivery?: "followup" | "steer") => Promise<CursorRun>;
  getUsage: (agentId: string, runId?: string) => Promise<CursorAgentUsage>;
};

function authHeader(apiKey: string): string {
  return `Basic ${Buffer.from(`${apiKey}:`, "utf8").toString("base64")}`;
}

/** Turn a Cursor error body into a sentence the room can show as an alert. */
export function cursorApiError(status: number, body: string): Error {
  let code = "";
  let message = body.replace(/\s+/g, " ").trim().slice(0, 240);
  try {
    const parsed = JSON.parse(body) as { error?: { code?: string; message?: string }; message?: string };
    if (typeof parsed.error?.code === "string") code = parsed.error.code;
    if (typeof parsed.error?.message === "string") message = parsed.error.message;
    else if (typeof parsed.message === "string") message = parsed.message;
  } catch {
    // Body was not JSON; keep the trimmed text.
  }
  if (code === "usage_limit_exceeded") {
    return new Error(
      "Cursor blocked the launch: prepaid balance is used up. Add funds or enable auto top-up, then try again.",
    );
  }
  const detail = message.replace(/\s+/g, " ").trim();
  return new Error(code ? `Cursor API ${status} (${code}): ${detail}` : `Cursor API ${status}: ${detail}`);
}

function asAgent(raw: Record<string, unknown>): CursorAgentListItem {
  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? "Agent"),
    status: String(raw.status ?? "ACTIVE"),
    url: String(raw.url ?? ""),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    updatedAt: String(raw.updatedAt ?? new Date().toISOString()),
    latestRunId: typeof raw.latestRunId === "string" ? raw.latestRunId : null,
  };
}

function asRun(raw: Record<string, unknown>, agentId: string): CursorRun {
  return {
    id: String(raw.id ?? ""),
    agentId: String(raw.agentId ?? agentId),
    status: String(raw.status ?? "CREATING"),
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    updatedAt: String(raw.updatedAt ?? new Date().toISOString()),
    durationMs: typeof raw.durationMs === "number" ? raw.durationMs : undefined,
  };
}

function asUsage(raw: unknown): CursorTokenUsage {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    inputTokens: typeof record.inputTokens === "number" ? record.inputTokens : 0,
    outputTokens: typeof record.outputTokens === "number" ? record.outputTokens : 0,
    cacheWriteTokens: typeof record.cacheWriteTokens === "number" ? record.cacheWriteTokens : 0,
    cacheReadTokens: typeof record.cacheReadTokens === "number" ? record.cacheReadTokens : 0,
    totalTokens: typeof record.totalTokens === "number" ? record.totalTokens : 0,
  };
}

export function createCursorClient(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  baseUrl = "https://api.cursor.com",
): CursorClient {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: authHeader(apiKey),
        accept: "application/json",
        ...(init?.body ? { "content-type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw cursorApiError(response.status, body || response.statusText);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  return {
    async listAgents(limit = 40) {
      const data = await request<{ items: CursorAgentListItem[] }>(
        `/v1/agents?limit=${Math.min(100, Math.max(1, limit))}&includeArchived=false`,
      );
      return data.items ?? [];
    },
    async getRun(agentId, runId) {
      try {
        return await request<CursorRun>(`/v1/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(runId)}`);
      } catch {
        return null;
      }
    },
    async createAgent(input) {
      const body: Record<string, unknown> = {
        prompt: { text: input.prompt },
      };
      if (input.name?.trim()) body.name = input.name.trim().slice(0, 100);
      if (input.repositoryUrl?.trim()) {
        body.repos = [
          {
            url: input.repositoryUrl.trim(),
            ...(input.startingRef?.trim() ? { startingRef: input.startingRef.trim() } : {}),
          },
        ];
      }
      const data = await request<Record<string, unknown>>("/v1/agents", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const agentRaw =
        data.agent && typeof data.agent === "object"
          ? (data.agent as Record<string, unknown>)
          : data;
      const agent = asAgent(agentRaw);
      const runRaw = data.run && typeof data.run === "object" ? (data.run as Record<string, unknown>) : null;
      return { agent, run: runRaw ? asRun(runRaw, agent.id) : null };
    },
    async createRun(agentId, prompt, delivery = "followup") {
      const payload: Record<string, unknown> = { prompt: { text: prompt } };
      if (delivery === "steer") payload.delivery = "steer";
      const data = await request<Record<string, unknown>>(
        `/v1/agents/${encodeURIComponent(agentId)}/runs`,
        { method: "POST", body: JSON.stringify(payload) },
      );
      return asRun(data, agentId);
    },
    async getUsage(agentId, runId) {
      const query = runId ? `?runId=${encodeURIComponent(runId)}` : "";
      const data = await request<Record<string, unknown>>(
        `/v1/agents/${encodeURIComponent(agentId)}/usage${query}`,
      );
      const runsRaw = Array.isArray(data.runs) ? data.runs : [];
      return {
        totalUsage: asUsage(data.totalUsage),
        runs: runsRaw.map((item) => {
          const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          return {
            id: String(record.id ?? ""),
            usageUuid: typeof record.usageUuid === "string" ? record.usageUuid : undefined,
            usage: asUsage(record.usage),
          };
        }),
      };
    },
  };
}

export async function pullLiveAgents(
  client: CursorClient,
  owners: Record<string, string>,
  defaultOwnerId: string | null = null,
): Promise<LiveCursorAgent[]> {
  const items = await client.listAgents(40);
  const live: LiveCursorAgent[] = [];
  for (const item of items) {
    if (item.status === "ARCHIVED") continue;
    let runStatus: CursorRunStatus | null = null;
    let runUpdatedAt: string | null = null;
    const runId = item.latestRunId ?? null;
    if (runId) {
      const run = await client.getRun(item.id, runId);
      if (run) {
        runStatus = run.status;
        runUpdatedAt = run.updatedAt;
      }
    }
    live.push({
      id: item.id,
      name: item.name,
      status: item.status,
      url: item.url,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      latestRunId: runId,
      runStatus,
      runUpdatedAt,
      ownerId: owners[item.id] ?? defaultOwnerId,
    });
  }
  return live;
}

/** Merge agents from several Cursor accounts; first owner wins on duplicate ids. */
export function mergeLiveAgents(batches: LiveCursorAgent[][]): LiveCursorAgent[] {
  const byId = new Map<string, LiveCursorAgent>();
  for (const batch of batches) {
    for (const agent of batch) {
      if (!byId.has(agent.id)) byId.set(agent.id, agent);
    }
  }
  return [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
