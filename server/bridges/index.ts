import { agents } from "../../lib/domain/catalog.ts";
import { GrokBridge } from "./grok.ts";
import { MockBridge } from "./mock.ts";
import { liveSchedule } from "./schedule.ts";
import type { AgentBridge, Schedule } from "./types.ts";

/**
 * Every agent id in the catalog is a Grok Build run.
 * With XAI_API_KEY, assigned work can call the live model; otherwise mocks keep the room alive for demos.
 * Tom's agent uses a progress loop so the board shows continuous Grok Build activity without a key.
 */
export function createBridges(
  env: { XAI_API_KEY?: string },
  schedule: Schedule = liveSchedule,
): Record<string, AgentBridge> {
  const bridges: Record<string, AgentBridge> = {};
  for (const agent of agents) {
    if (agent.id === "grok-tom") {
      bridges[agent.id] = new MockBridge(agent.id, schedule, "progress_loop");
      continue;
    }
    bridges[agent.id] = env.XAI_API_KEY ? new GrokBridge(agent.id) : new MockBridge(agent.id, schedule);
  }
  return bridges;
}
