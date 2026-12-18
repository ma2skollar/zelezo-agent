import type { Person, Role, Task } from "./types.ts";

export function roleLabel(role: Role): string {
  if (role === "admin") return "Admin";
  if (role === "pm") return "Project manager";
  return "Developer";
}

export function canManage(person: Person | undefined): boolean {
  return person?.role === "admin" || person?.role === "pm";
}

export function canSteerTask(person: Person | undefined, task: Task): boolean {
  if (!person) return false;
  if (canManage(person)) return true;
  return task.assigneeId === person.id;
}
