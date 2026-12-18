import assert from "node:assert/strict";
import test from "node:test";
import { mongoErrorMessage, mongoUri } from "./mongo.ts";

test("mongo config reads MONGODB_URI and hides connection details", () => {
  assert.equal(mongoUri({}), null);
  assert.equal(mongoUri({ MONGODB_URI: "  mongodb://localhost/zelezo  " }), "mongodb://localhost/zelezo");
  assert.equal(mongoErrorMessage(new Error("connect ECONNREFUSED")), "connect ECONNREFUSED");
  assert.equal(mongoErrorMessage(new Error("bad auth mongodb+srv://user:secret@host")), "MongoDB request failed.");
});
