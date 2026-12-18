import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { userId } from "../lib/domain/ids.ts";
import { handleApi } from "./api.ts";
import { bootRoom } from "./boot.ts";
import { createMemoryStore } from "./store.ts";

test("MCP can post an update and wait for an answer", async () => {
  const store = createMemoryStore();
  const secret = "test-secret-key-32bytes-minimum";
  const room = await bootRoom({}, { store, secret, autostart: false });
  const projectId = room.snapshot().project.id;
  room.ensurePerson({ id: userId.lena, name: "Lena", role: "pm", email: null, memberships: [{ projectId, role: "pm" }] });
  room.ensurePerson({ id: userId.tom, name: "Tom", role: "developer", email: null, memberships: [{ projectId, role: "developer" }] });
  room.handle("lena-laptop", { type: "join", personId: userId.lena });
  const created = room.handle("lena-laptop", { type: "create_task", title: "Sort the mail" });
  assert.equal(created.ok, true);
  const mailTask = room.snapshot().tasks.find((task) => task.title === "Sort the mail")?.id;
  assert.ok(mailTask);
  const issued = room.mintToken(userId.tom, "CLI", ["mcp", "proxy", "ingest", "read"]);
  const server = createServer((req, res) => {
    void handleApi(req, res, room);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  async function rpc(body: unknown) {
    const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${issued.token}` },
      body: JSON.stringify(body),
    });
    return (await response.json()) as { result?: { content?: { text: string }[] }; error?: { message: string } };
  }

  try {
    const listed = (await rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as {
      result?: { tools?: { name: string }[] };
    };
    assert.equal(listed.result?.tools?.some((tool) => tool.name === "list_tasks"), true);

    const updated = await rpc({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "post_update", arguments: { taskId: mailTask, body: "Twelve threads are rent questions." } },
    });
    assert.match(updated.result?.content?.[0]?.text ?? "", /"ok":true/);
    assert.match(room.snapshot().events.at(-1)?.body ?? "", /rent questions/);

    const pending = rpc({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "ask_team",
        arguments: {
          taskId: mailTask,
          body: "File rent questions under the house account?",
          choices: ["Yes", "No"],
          waitMs: 2000,
        },
      },
    });
    let question = room.snapshot().questions.find((item) => item.body.includes("house account"));
    for (let attempt = 0; attempt < 20 && !question; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      question = room.snapshot().questions.find((item) => item.body.includes("house account"));
    }
    assert.ok(question);
    room.handle("tom-laptop", { type: "join", personId: userId.tom });
    room.handle("tom-laptop", { type: "answer", questionId: question.id, text: "Yes" });
    const answered = await pending;
    assert.match(answered.result?.content?.[0]?.text ?? "", /Yes/);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
