import { GrokBridge } from "./grok.ts";
import { MockBridge } from "./mock.ts";
import { liveSchedule } from "./schedule.ts";
import type { AgentBridge, Schedule } from "./types.ts";

export function createBridges(
  env: { XAI_API_KEY?: string },
  schedule: Schedule = liveSchedule,
): Record<string, AgentBridge> {
  return {
    claude: new MockBridge("claude", schedule),
    opencode: new MockBridge("opencode", schedule),
    grok: env.XAI_API_KEY ? new GrokBridge("grok") : new MockBridge("grok", schedule),
  };
}
