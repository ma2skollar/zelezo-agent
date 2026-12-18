import assert from "node:assert/strict";
import test from "node:test";
import { pileLabel, sortTenantMail, sortThread } from "./mailSort.ts";

test("staff @lindenhof.example senders skip the tenant sorter", () => {
  const result = sortTenantMail({
    from: "Mara Klein <mara@lindenhof.example>",
    subject: "Can sorting ignore internal senders?",
    body: "Staff mail keeps landing in the tenant piles.",
  });
  assert.equal(result.pile, "staff");
  assert.match(result.reason, /lindenhof\.example/i);
});

test("tenant heating mail goes to Urgent", () => {
  const result = sortTenantMail({
    from: "Tenant <apt12@example.com>",
    subject: "No heat in the bedroom",
    body: "The radiator is cold since Monday.",
  });
  assert.equal(result.pile, "urgent");
  assert.equal(pileLabel(result.pile), "Urgent");
});

test("tenant boiler and cold water also go to Urgent", () => {
  assert.equal(
    sortTenantMail({
      from: "a@example.com",
      subject: "Boiler noise",
      body: "Loud overnight.",
    }).pile,
    "urgent",
  );
  assert.equal(
    sortTenantMail({
      from: "a@example.com",
      subject: "Water",
      body: "Only cold water in the kitchen.",
    }).pile,
    "urgent",
  );
});

test("other tenant mail stays General until rent/document rules exist", () => {
  const result = sortTenantMail({
    from: "Tenant <apt3@example.com>",
    subject: "Parking permit",
    body: "Where do I renew the permit for the courtyard?",
  });
  assert.equal(result.pile, "general");
});

test("thread pile follows the latest message", () => {
  const result = sortThread([
    {
      from: "Tenant <apt1@example.com>",
      subject: "Hello",
      body: "General question about keys.",
      at: "2026-12-18T08:00:00.000Z",
    },
    {
      from: "Tenant <apt1@example.com>",
      subject: "Re: Hello",
      body: "Also the heating failed tonight.",
      at: "2026-12-18T09:00:00.000Z",
    },
  ]);
  assert.equal(result.pile, "urgent");
});
