import { MockBridge } from "./mock.ts";
import { liveSchedule } from "./schedule.ts";
import type { AgentBridge, Schedule } from "./types.ts";

export function createBridges(
  _env: { XAI_API_KEY?: string },
  schedule: Schedule = liveSchedule,
): Record<string, AgentBridge> {
  return {
    "lena-grok": new MockBridge("lena-grok", schedule),
    "tom-grok": new MockBridge("tom-grok", schedule),
    "sara-grok": new MockBridge("sara-grok", schedule),
  };
}
