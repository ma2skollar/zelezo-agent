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

export type CreateCursorAgentInput = {
  prompt: string;
  name?: string;
  repositoryUrl?: string | null;
  startingRef?: string | null;
};

/** Token use reported by GET /v1/agents/{id}/usage for one Cursor account's agent. */
export type CursorTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  totalTokens: number;
};

/** One agent's usage, including the optional dollar cost on newer Cursor responses. */
export type CursorAgentUsage = CursorTokenUsage & {
  /** Charged US cents for this agent. Null when the response has no cost object. */
  chargedCents: number | null;
  rawCostCents: number | null;
};

/** Current-cycle spend and the enforced per-user limit from POST /teams/spend. */
export type CursorAccountMoney = {
  /** True when the spend endpoint returned this key's user. */
  available: boolean;
  /** On-demand spend in US cents. Null when spend was not returned. */
  spendCents: number | null;
  /** Included plus on-demand spend in US cents. */
  overallSpendCents: number | null;
  /** Enforced per-user limit in US dollars. Null when no limit is set or spend was not returned. */
  limitDollars: number | null;
  /** Why a dollar limit is missing. Null when spend was read. */
  note: string | null;
};

export function emptyTokenUsage(): CursorTokenUsage {
  return { inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, totalTokens: 0 };
}

export function addTokenUsage(left: CursorTokenUsage, right: CursorTokenUsage): CursorTokenUsage {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    cacheWriteTokens: left.cacheWriteTokens + right.cacheWriteTokens,
    cacheReadTokens: left.cacheReadTokens + right.cacheReadTokens,
    totalTokens: left.totalTokens + right.totalTokens,
  };
}

export type CursorClient = {
  listAgents: (limit?: number) => Promise<CursorAgentListItem[]>;
  /** Every agent on the key, including archived, following pagination. */
  listAllAgents: () => Promise<CursorAgentListItem[]>;
  getRun: (agentId: string, runId: string) => Promise<CursorRun | null>;
  createAgent: (input: CreateCursorAgentInput) => Promise<{ agent: CursorAgentListItem; run: CursorRun | null }>;
  /** Token use and optional charged cents for one agent on the authenticated Cursor account. */
  getUsage: (agentId: string) => Promise<CursorAgentUsage>;
  /** Dollar spend and the per-user limit for the API key's Cursor account, when the key can read them. */
  getAccountMoney: () => Promise<CursorAccountMoney>;
  /** Follow-up (`steer` false) or steer into the active run (`steer` true). */
  sendRun: (agentId: string, text: string, steer: boolean) => Promise<{ delivery: string }>;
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
    // Body was not JSON.
  }
  if (code === "usage_limit_exceeded") {
    return new Error(
      "Cursor blocked the launch: prepaid balance is used up. Add funds or enable auto top-up, then try again.",
    );
  }
  const detail = message.replace(/\s+/g, " ").trim();
  return new Error(code ? `Cursor API ${status} (${code}): ${detail}` : `Cursor API ${status}: ${detail}`);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asCost(raw: unknown): { chargedCents: number | null; rawCostCents: number | null } {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!record) return { chargedCents: null, rawCostCents: null };
  return { chargedCents: finiteNumber(record.chargedCents), rawCostCents: finiteNumber(record.rawCostCents) };
}

function asUsage(raw: unknown): CursorTokenUsage {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const num = (key: string) => {
    const value = record[key];
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  };
  return {
    inputTokens: num("inputTokens"),
    outputTokens: num("outputTokens"),
    cacheWriteTokens: num("cacheWriteTokens"),
    cacheReadTokens: num("cacheReadTokens"),
    totalTokens: num("totalTokens"),
  };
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
      throw cursorApiError(response.status, body || response.statusText);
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
    async listAllAgents() {
      const items: CursorAgentListItem[] = [];
      const seenCursors = new Set<string>();
      let cursor = "";
      for (let page = 0; page < 10; page += 1) {
        const query = new URLSearchParams({ limit: "100", includeArchived: "true" });
        if (cursor) query.set("cursor", cursor);
        const data = await request<{ items?: Record<string, unknown>[]; nextCursor?: string }>(`/v1/agents?${query.toString()}`);
        for (const raw of data.items ?? []) {
          if (raw && typeof raw === "object") items.push(asAgent(raw));
        }
        const next = typeof data.nextCursor === "string" ? data.nextCursor : "";
        if (!next || seenCursors.has(next)) break;
        seenCursors.add(next);
        cursor = next;
      }
      return items;
    },
    async getRun(agentId, runId) {
      try {
        return await request<CursorRun>(`/v1/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(runId)}`);
      } catch {
        return null;
      }
    },
    async createAgent(input) {
      const body: Record<string, unknown> = { prompt: { text: input.prompt } };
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
      const agentRaw = data.agent && typeof data.agent === "object" ? (data.agent as Record<string, unknown>) : data;
      const agent = asAgent(agentRaw);
      const runRaw = data.run && typeof data.run === "object" ? (data.run as Record<string, unknown>) : null;
      const run = runRaw
        ? {
            id: String(runRaw.id ?? ""),
            agentId: String(runRaw.agentId ?? agent.id),
            status: String(runRaw.status ?? "CREATING"),
            createdAt: String(runRaw.createdAt ?? new Date().toISOString()),
            updatedAt: String(runRaw.updatedAt ?? new Date().toISOString()),
          }
        : null;
      return { agent, run };
    },
    async getUsage(agentId) {
      const data = await request<Record<string, unknown>>(`/v1/agents/${encodeURIComponent(agentId)}/usage`);
      const runs = Array.isArray(data.runs) ? data.runs : [];
      const tokens =
        data.totalUsage && typeof data.totalUsage === "object"
          ? asUsage(data.totalUsage)
          : runs.reduce<CursorTokenUsage>((sum, item) => {
              const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
              return addTokenUsage(sum, asUsage(record.usage));
            }, emptyTokenUsage());
      const cost = asCost(data.cost);
      if (cost.chargedCents == null) {
        let charged = 0;
        let raw = 0;
        let sawCharged = false;
        let sawRaw = false;
        for (const item of runs) {
          const record = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
          const runCost = asCost(record.cost);
          if (runCost.chargedCents != null) {
            sawCharged = true;
            charged += runCost.chargedCents;
          }
          if (runCost.rawCostCents != null) {
            sawRaw = true;
            raw += runCost.rawCostCents;
          }
        }
        if (sawCharged) cost.chargedCents = charged;
        if (cost.rawCostCents == null && sawRaw) cost.rawCostCents = raw;
      }
      return { ...tokens, ...cost };
    },
    async getAccountMoney() {
      const empty: CursorAccountMoney = {
        available: false,
        spendCents: null,
        overallSpendCents: null,
        limitDollars: null,
        note: "This Cursor key did not return a spending limit in dollars.",
      };
      let email: string | null = null;
      try {
        const me = await request<{ userEmail?: string }>("/v1/me");
        email = typeof me.userEmail === "string" && me.userEmail.trim() ? me.userEmail.trim() : null;
      } catch {
        email = null;
      }
      try {
        const members: Record<string, unknown>[] = [];
        for (let page = 1; page <= 5; page += 1) {
          const data = await request<{ teamMemberSpend?: unknown[]; totalPages?: number }>("/teams/spend", {
            method: "POST",
            body: JSON.stringify({ page, pageSize: 100 }),
          });
          const batch = Array.isArray(data.teamMemberSpend) ? data.teamMemberSpend : [];
          for (const item of batch) {
            if (item && typeof item === "object") members.push(item as Record<string, unknown>);
          }
          const pages = typeof data.totalPages === "number" && data.totalPages > 0 ? data.totalPages : 1;
          if (page >= pages || batch.length === 0) break;
        }
        const match = email
          ? members.find((member) => String(member.email ?? "").trim().toLowerCase() === email.toLowerCase())
          : members.length === 1
            ? members[0]
            : undefined;
        if (!match) {
          if (members.length > 1) {
            return {
              ...empty,
              note: "This key can read team spend, but it is not tied to one Cursor user.",
            };
          }
          return empty;
        }
        const limit = finiteNumber(match.effectivePerUserLimitDollars) ?? finiteNumber(match.monthlyLimitDollars);
        const spendCents = finiteNumber(match.spendCents);
        const overall = finiteNumber(match.overallSpendCents) ?? spendCents;
        return { available: true, spendCents, overallSpendCents: overall, limitDollars: limit, note: null };
      } catch {
        return empty;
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
