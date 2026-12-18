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

/** One turn from the legacy conversation endpoint. Messages have no timestamps. */
export type CursorMessage = {
  id: string;
  type: string;
  text: string;
};

export type CursorClient = {
  listAgents: (limit?: number) => Promise<CursorAgentListItem[]>;
  getRun: (agentId: string, runId: string) => Promise<CursorRun | null>;
  /** Follow-up (`steer` false) or steer into the active run (`steer` true). */
  sendRun: (agentId: string, text: string, steer: boolean) => Promise<{ delivery: string }>;
  /** Full user and assistant history. v1 has no transcript route, so this reads `/v0/agents/{id}/conversation`. */
  getConversation: (agentId: string) => Promise<CursorMessage[]>;
};

function authHeader(apiKey: string): string {
  return `Basic ${Buffer.from(`${apiKey}:`, "utf8").toString("base64")}`;
}

export function createCursorClient(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  baseUrl = "https://api.cursor.com",
): CursorClient {
  async function request<T>(path: string, init?: { method?: string; body?: string }): Promise<T> {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: init?.method ?? "GET",
      body: init?.body,
      headers: {
        authorization: authHeader(apiKey),
        accept: "application/json",
        ...(init?.body ? { "content-type": "application/json" } : {}),
      },
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`Cursor API ${response.status}: ${body.slice(0, 200) || response.statusText}`);
    }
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
    async sendRun(agentId, text, steer) {
      const payload = steer ? { prompt: { text }, delivery: "steer" } : { prompt: { text } };
      const data = await request<{ run?: { status?: string }; delivery?: string }>(
        `/v1/agents/${encodeURIComponent(agentId)}/runs`,
        { method: "POST", body: JSON.stringify(payload) },
      );
      return { delivery: data.delivery ?? data.run?.status ?? "sent" };
    },
    async getConversation(agentId) {
      try {
        const data = await request<{ messages?: Array<{ id?: string; type?: string; text?: string }> }>(
          `/v0/agents/${encodeURIComponent(agentId)}/conversation`,
        );
        return (data.messages ?? []).flatMap((message, index) => {
          const text = typeof message.text === "string" ? message.text.trim() : "";
          if (!text) return [];
          return [{ id: message.id?.trim() || `message-${index + 1}`, type: message.type?.trim() || "message", text }];
        });
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("Cursor API 404")) return [];
        throw error;
      }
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
