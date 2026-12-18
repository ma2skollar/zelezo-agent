import { projectShell } from "./catalog.ts";
import { emptyRoom } from "./reduce.ts";
import type { RoomState } from "./types.ts";

/**
 * Board starts with people, tasks, and the project inbox.
 * There is no seeded activity log — the feed only grows from live room actions
 * and model turns.
 */
export function initialRoom(): RoomState {
  const state = emptyRoom();
  return {
    ...state,
    project: {
      ...state.project,
      request:
        projectShell.request ||
        "We need one shared mailbox for the house, a way to sort what tenants send us, reply drafts that use our house notes, and a test on 50 real tenant emails before we trust it.",
    },
  };
}
