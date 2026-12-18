import { createXai } from "@ai-sdk/xai";
import { generateText } from "ai";
import type { Question, Task } from "../../lib/domain/types.ts";
import { parseGrokReport, type GrokReport } from "./parse.ts";
import { promptFor } from "./prompt.ts";
import type { AgentBridge, BridgeContext } from "./types.ts";

const modelId = "grok-4.7";

export async function completeWithGrok(apiKey: string, model: string, prompt: string): Promise<string> {
  const { text } = await generateText({
    model: createXai({ apiKey })(model),
    abortSignal: AbortSignal.timeout(25_000),
    prompt,
  });
  return text;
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
      const apiKey = process.env.XAI_API_KEY;
      if (!apiKey) {
        ctx.recordUpdate(this.id, task.id, "Grok Build has no API key. The task stays in progress.");
        return;
      }
      const project = ctx.state().project;
      const text = await completeWithGrok(
        apiKey,
        modelId,
        promptFor(task, answer, project.client, project.request),
      );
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
