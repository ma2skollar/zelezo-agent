import { xai } from "@ai-sdk/xai";
import { generateText } from "ai";
import type { Question, Task } from "../../lib/domain/types.ts";
import { parseGrokReport, type GrokReport } from "./parse.ts";
import type { AgentBridge, BridgeContext } from "./types.ts";

const modelId = "grok-4.7";

function promptFor(task: Task, answer: string | null): string {
  const decision = answer ? `A teammate answered: ${answer}` : "Nobody has answered a question yet.";
  return `You are Grok Build, a coding agent the whole team can see in a shared project room. Speak in short sentences a teammate can read aloud. Do not invent client facts.

Project: Hausverwaltung Lindenhof, an email module for tenant mail.
Task: ${task.title}
${decision}

Return JSON only, with no markdown:
{"activity":"one short present-tense line","update":"one or two sentences of progress","status":"in_progress"|"needs_input"|"done","question":null|{"body":"one question","choices":["first choice","second choice"]}}

Ask a question only when a person must decide. Otherwise question is null.`;
}

export class GrokBridge implements AgentBridge {
  readonly kind = "grok" as const;
  readonly id: string;

  constructor(id: string) {
    this.id = id;
  }

  start(): void {}

  onAssigned(ctx: BridgeContext, task: Task): void {
    ctx.setActivity(this.id, "Reading the task.");
    void this.run(ctx, task, null);
  }

  onAnswer(ctx: BridgeContext, question: Question, text: string): void {
    if (question.agentId !== this.id) return;
    const task = ctx.state().tasks.find((item) => item.id === question.taskId);
    if (!task) return;
    ctx.setStatus(task.id, "in_progress", this.id, "Continuing from the answer.");
    ctx.setActivity(this.id, "Reading the answer.");
    void this.run(ctx, task, text);
  }

  private async run(ctx: BridgeContext, task: Task, answer: string | null): Promise<void> {
    try {
      const { text } = await generateText({
        model: xai(modelId),
        abortSignal: AbortSignal.timeout(25_000),
        prompt: promptFor(task, answer),
      });
      const report = parseGrokReport(text);
      if (!report) {
        ctx.recordUpdate(this.id, task.id, "Grok Build came back with nothing to show.");
        return;
      }
      this.apply(ctx, task, report);
    } catch (error) {
      console.error("Grok bridge failed", error instanceof Error ? error.message : "unknown");
      ctx.recordUpdate(this.id, task.id, "Grok Build could not reach the model. The task stays in progress.");
    }
  }

  private apply(ctx: BridgeContext, task: Task, report: GrokReport): void {
    ctx.recordUpdate(this.id, task.id, report.update);
    ctx.setActivity(this.id, report.activity);
    if (report.question) {
      const agent = ctx.state().agents.find((item) => item.id === this.id);
      const personId = task.assigneeId ?? agent?.ownerId;
      if (!personId) return;
      ctx.ask({
        agentId: this.id,
        taskId: task.id,
        personId,
        body: report.question.body,
        choices: report.question.choices,
      });
      return;
    }
    ctx.setStatus(task.id, report.status, this.id, report.update);
  }
}
