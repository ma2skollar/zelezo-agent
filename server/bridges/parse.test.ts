import assert from "node:assert/strict";
import test from "node:test";
import { parseGrokReport } from "./parse.ts";

test("parses a fenced Grok report with a question", () => {
  const report = parseGrokReport(`\`\`\`json
{"activity":"Asking Lena","update":"The test set needs a source.","status":"needs_input","question":{"body":"Which mailbox?","choices":["The house inbox","A sample export"]}}
\`\`\``);
  assert.equal(report?.status, "needs_input");
  assert.equal(report?.question?.body, "Which mailbox?");
  assert.deepEqual(report?.question?.choices, ["The house inbox", "A sample export"]);
});

test("treats prose as progress", () => {
  const report = parseGrokReport("The mailbox export is on the task.");
  assert.equal(report?.status, "in_progress");
  assert.match(report?.update ?? "", /mailbox export/);
  assert.equal(report?.question, null);
});

test("rejects an empty report", () => {
  assert.equal(parseGrokReport("   "), null);
});
