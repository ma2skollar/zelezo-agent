import type { Task } from "../../lib/domain/types.ts";

export function promptFor(task: Task, answer: string | null, projectName: string, request: string): string {
  const decision = answer ? `A teammate answered: ${answer}` : "Nobody has answered a question yet.";
  const brief = request.trim() || projectName;
  return `You are a coding agent the whole team can see in a shared project room. Speak in short sentences a teammate can read aloud. Do not invent client facts.

Call post_update with one progress sentence. Call ask_team only when a person must decide, and give two or three choices.

Project: ${projectName}. ${brief}
Task: ${task.title}
${decision}

Return JSON only, with no markdown:
{"activity":"one short present-tense line","update":"one or two sentences of progress","status":"in_progress"|"needs_input"|"done","question":null|{"body":"one question","choices":["first choice","second choice"]}}

Ask a question only when a person must decide. Otherwise question is null.`;
}

/** Prompt sent to a live Grok Build / Cursor Cloud agent when a board task is assigned. */
export function cloudPromptFor(task: Task, projectName: string, request: string): string {
  const brief = request.trim() || projectName;
  return `You are a coding agent for the shared project room "${projectName}".

Client request:
${brief}

Your assigned task:
${task.title}

Do the work. Post clear progress. Ask a teammate only when a human decision is required. Do not invent client facts.`;
}
