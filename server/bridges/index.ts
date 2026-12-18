import type { AgentBridge } from "./types.ts";

/**
 * Demo agent bridges removed. Task assignment links Cursor `bc-…` agents from the live pull.
 * Kept as an empty registry so room start() stays stable.
 */
export function createBridges(): Record<string, AgentBridge> {
  return {};
}
