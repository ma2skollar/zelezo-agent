export type GrokReport = {
  activity: string;
  update: string;
  status: "in_progress" | "needs_input" | "done";
  question: { body: string; choices: string[] } | null;
};

const statuses = new Set<GrokReport["status"]>(["in_progress", "needs_input", "done"]);

function prose(text: string): GrokReport {
  const update = text.replace(/\s+/g, " ").slice(0, 320);
  return {
    activity: "Working on the task.",
    update,
    status: "in_progress",
    question: null,
  };
}

export function parseGrokReport(text: string): GrokReport | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const source = fenced?.[1]?.trim() || trimmed;
  try {
    const value: unknown = JSON.parse(source);
    if (!value || typeof value !== "object") return prose(trimmed);
    const record = value as Record<string, unknown>;
    const update = typeof record.update === "string" ? record.update.trim() : "";
    const activity = typeof record.activity === "string" ? record.activity.trim() : "";
    const rawStatus = typeof record.status === "string" ? record.status : "";
    const status = statuses.has(rawStatus as GrokReport["status"])
      ? (rawStatus as GrokReport["status"])
      : "in_progress";
    let question: GrokReport["question"] = null;
    if (record.question && typeof record.question === "object") {
      const asked = record.question as Record<string, unknown>;
      const body = typeof asked.body === "string" ? asked.body.trim() : "";
      const choices = Array.isArray(asked.choices)
        ? asked.choices
            .filter((choice): choice is string => typeof choice === "string" && choice.trim().length > 0)
            .map((choice) => choice.trim())
            .slice(0, 3)
        : [];
      if (body && choices.length >= 2) question = { body, choices };
    }
    if (!update && !activity) return prose(trimmed);
    return {
      activity: activity || update,
      update: update || activity,
      status: question ? "needs_input" : status === "needs_input" ? "in_progress" : status,
      question,
    };
  } catch {
    return prose(trimmed);
  }
}
