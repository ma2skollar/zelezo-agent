import type { TaskStatus } from "./types.ts";

export const statusOrder: TaskStatus[] = ["up_next", "in_progress", "needs_input", "done"];

export function statusLabel(status: TaskStatus): string {
  switch (status) {
    case "up_next":
      return "Up next";
    case "in_progress":
      return "In progress";
    case "needs_input":
      return "Needs input";
    case "done":
      return "Done";
  }
}
