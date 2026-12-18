import assert from "node:assert/strict";
import test from "node:test";
import { shouldReplace } from "./seed-lindenhof.ts";

test("the Lindenhof command fills an empty project and refuses an existing one", () => {
  assert.equal(shouldReplace({ events: 0, tasks: 0, people: 0 }, false), true);
  assert.equal(shouldReplace({ events: 1, tasks: 0, people: 0 }, false), false);
  assert.equal(shouldReplace({ events: 0, tasks: 0, people: 2 }, false), false);
  assert.equal(shouldReplace({ events: 3, tasks: 4, people: 2 }, true), true);
});
