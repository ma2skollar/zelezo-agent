import { SdkBridge } from "./sdk.ts";
import type { AgentBridge } from "./types.ts";

/**
 * Live board agents are Cursor `bc-…` runs. They do not start a local model.
 * SdkBridge is the in-app BYOK path (`start_agent`). External CLIs use MCP and the proxy.
 */
export function createBridges(): Record<string, AgentBridge> {
  return {
    sdk: new SdkBridge("sdk"),
  };
}
