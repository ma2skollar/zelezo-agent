import type { Question, Task } from "../../lib/domain/types.ts";
import type { AgentBridge, BridgeContext, Schedule } from "./types.ts";

export type MockBehavior = "oneshot" | "progress_loop";

const progressLines = [
  "Reading the shared mailbox. 14 unread threads from tenants.",
  "Splitting threads into rent, repairs, and documents.",
  "Holding repair threads until the reply rule is settled.",
  "Filing rent questions under the house account.",
];

function resumeLines(text: string): string[] {
  if (text === "Write a reply draft") {
    return [
      "Repair requests get a reply draft.",
      "Pulling the caretaker's hours and the repair form from the house notes.",
      "Drafting tenant replies with that rule.",
    ];
  }
  if (text === "Only forward to the caretaker") {
    return [
      "Repair requests are only forwarded to the caretaker.",
      "Leaving rent and document mail on the draft path.",
      "Forwarding repair threads to the caretaker.",
    ];
  }
  return [
    `Working from the answer: ${text}`,
    "Checking that rule against the house notes.",
    "Continuing the reply drafts.",
  ];
}

/** Simulated Grok Build cloud agent when no live model key is wired. */
export class MockBridge implements AgentBridge {
  readonly kind = "mock" as const;
  readonly id: string;
  private readonly schedule: Schedule;
  private readonly behavior: MockBehavior;
  private looping = false;

  constructor(id: string, schedule: Schedule, behavior: MockBehavior = "oneshot") {
    this.id = id;
    this.schedule = schedule;
    this.behavior = behavior;
  }

  start(ctx: BridgeContext): void {
    if (this.behavior === "progress_loop") this.ensureLoop(ctx);
  }

  onAssigned(ctx: BridgeContext, task: Task): void {
    if (task.status === "needs_input") return;
    if (this.behavior === "progress_loop") {
      this.ensureLoop(ctx);
      return;
    }
    this.play(ctx, task.id, [
      `Reading “${task.title}”.`,
      "Checking it against the house mailbox and the notes we already have.",
      "Leaving the next step on the task.",
    ]);
  }

  onAnswer(ctx: BridgeContext, question: Question, text: string): void {
    if (question.agentId !== this.id) return;
    ctx.setStatus(question.taskId, "in_progress", this.id, "Continuing from the answer.");
    this.play(ctx, question.taskId, resumeLines(text));
  }

  private play(ctx: BridgeContext, taskId: string, lines: string[]): void {
    const [first, ...rest] = lines;
    if (first) ctx.recordUpdate(this.id, taskId, first);
    rest.forEach((line, index) => {
      this.schedule(() => ctx.recordUpdate(this.id, taskId, line), 700 * (index + 1));
    });
  }

  private ensureLoop(ctx: BridgeContext): void {
    if (this.looping) return;
    this.looping = true;
    let index = 1;
    const tick = () => {
      const task = ctx.state().tasks.find((item) => item.agentId === this.id && item.status === "in_progress");
      if (task) {
        const line = progressLines[index % progressLines.length] ?? progressLines[0];
        index += 1;
        if (index % 2 === 0) ctx.recordUpdate(this.id, task.id, line);
        else ctx.setActivity(this.id, line);
      }
      this.schedule(tick, 3500);
    };
    this.schedule(tick, 1600);
  }
}
