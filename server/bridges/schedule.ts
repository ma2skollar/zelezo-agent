import type { Schedule } from "./types.ts";

export function liveSchedule(fn: () => void, ms = 0): void {
  setTimeout(fn, ms);
}

export function createManualSchedule() {
  const queue: Array<() => void> = [];
  const schedule: Schedule = (fn) => {
    queue.push(fn);
  };
  return {
    schedule,
    flush() {
      let guard = 0;
      while (queue.length > 0 && guard < 30) {
        const fn = queue.shift();
        guard += 1;
        fn?.();
      }
    },
  };
}
