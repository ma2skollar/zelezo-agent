import assert from "node:assert/strict";
import test from "node:test";
import { createRoom } from "../../server/room.ts";
import { emptyRoom } from "./reduce.ts";
import { viewFor } from "./view.ts";

test("a developer snapshot keeps only that person's work", () => {
  const room = createRoom({ autostart: false, env: {}, cursorClient: null, initial: emptyRoom() });
  const projectId = room.snapshot().project.id;
  const person = (id: string, name: string, role: "admin" | "pm" | "developer") => ({
    id,
    name,
    role,
    email: null,
    memberships: [{ projectId, role }],
  });
  room.ensurePerson(person("admin", "Admin", "admin"));
  room.ensurePerson(person("ma2skollar", "Matus", "developer"));
  room.ensurePerson(person("pm", "PM", "pm"));
  assert.equal(room.snapshot().project.client, "");
  room.handle("admin-laptop", { type: "join", personId: "admin" });
  assert.equal(room.handle("admin-laptop", { type: "create_task", title: "Own work" }).ok, true);
  assert.equal(room.handle("admin-laptop", { type: "create_task", title: "Other work" }).ok, true);
  const own = room.snapshot().tasks.find((task) => task.title === "Own work");
  const other = room.snapshot().tasks.find((task) => task.title === "Other work");
  assert.ok(own && other);
  assert.equal(room.handle("admin-laptop", { type: "assign", taskId: own.id, assigneeId: "ma2skollar", agentId: null }).ok, true);
  assert.equal(room.handle("admin-laptop", { type: "assign", taskId: other.id, assigneeId: "pm", agentId: null }).ok, true);
  const developer = viewFor(room.snapshot(), "ma2skollar");
  assert.deepEqual(
    developer.tasks.map((task) => task.title),
    ["Own work"],
  );
  assert.deepEqual(
    developer.people.map((item) => item.id),
    ["ma2skollar"],
  );
  assert.equal(viewFor(room.snapshot(), "pm").tasks.length, 2);
  assert.equal(viewFor(room.snapshot(), "admin").tasks.length, 2);
});
