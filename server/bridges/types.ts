import type { Question, RoomState, Task, TaskStatus } from "../../lib/domain/types.ts";

/**
 * A bridge turns agent work into room events.
 * The UI never imports a bridge. A new coding agent implements this interface
 * and registers in server/bridges/index.ts.
 */
export type BridgeContext = {
  state: () => RoomState;
  setStatus: (taskId: string, status: TaskStatus, actorId: string, body: string) => void;
  setActivity: (agentId: string, activity: string) => void;
  recordUpdate: (agentId: string, taskId: string, body: string) => void;
  ask: (input: { agentId: string; taskId: string; personId: string; body: string; choices: string[] }) => void;
};

export type BridgeKind = "mock" | "sdk" | "external";

export interface AgentBridge {
  readonly id: string;
  readonly kind: BridgeKind;
  start(ctx: BridgeContext): void;
  onAssigned(ctx: BridgeContext, task: Task): void;
  onAnswer(ctx: BridgeContext, question: Question, text: string): void;
}

export type Schedule = (fn: () => void, ms?: number) => void;
