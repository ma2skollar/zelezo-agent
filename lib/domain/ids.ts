/** Seed identities. New users and tasks use `crypto.randomUUID()`; these stay fixed so the Lindenhof board is stable. */

export const userId = {
  lena: "8d1c6b2a-4e77-4a1e-9c31-6b0f0a11a001",
  tom: "8d1c6b2a-4e77-4a1e-9c31-6b0f0a11a002",
  sara: "8d1c6b2a-4e77-4a1e-9c31-6b0f0a11a003",
} as const;

export const taskId = {
  connectMailbox: "c3a91e70-5b18-4d44-8f62-01e7b2c4d001",
  sortMail: "c3a91e70-5b18-4d44-8f62-01e7b2c4d002",
  replyDrafts: "c3a91e70-5b18-4d44-8f62-01e7b2c4d003",
  testMail: "c3a91e70-5b18-4d44-8f62-01e7b2c4d004",
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

const legacyUsers: Record<string, string> = {
  lena: userId.lena,
  tom: userId.tom,
  sara: userId.sara,
};

const legacyTasks: Record<string, string> = {
  "connect-mailbox": taskId.connectMailbox,
  "sort-mail": taskId.sortMail,
  "reply-drafts": taskId.replyDrafts,
  "test-mail": taskId.testMail,
};

/** Map a stored user id onto a UUID. Unknown ids, including "client", stay as they are. */
export function mapUserId(id: string): string {
  return legacyUsers[id] ?? id;
}

/** Map a stored task id onto a UUID. `task-<uuid>` from the previous generator drops the prefix. */
export function mapTaskId(id: string): string {
  if (legacyTasks[id]) return legacyTasks[id];
  if (id.startsWith("task-") && isUuid(id.slice("task-".length))) return id.slice("task-".length);
  return id;
}
