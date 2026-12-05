import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { AddressInfo } from "net";
import { createApp } from "../src/app";
import { createSupportTicketSchema, adminSupportUpdateSchema, supportReplySchema } from "../src/schemas/supportSchemas";
import { priorityFor } from "../src/services/supportService";

/**
 * Self-service support: validation, priority routing and route guards.
 * No database: the HTTP checks are all rejected by auth before a query runs.
 */

describe("support ticket validation", () => {
  const base = { category: "payment_issues", subject: "Paid twice", description: "I was charged twice for lunch today." };

  test("accepts a normal ticket", () => {
    assert.equal(createSupportTicketSchema.safeParse(base).success, true);
  });

  test("rejects unknown categories, short text and oversized text", () => {
    assert.equal(createSupportTicketSchema.safeParse({ ...base, category: "payout_hack" }).success, false);
    assert.equal(createSupportTicketSchema.safeParse({ ...base, subject: "x" }).success, false);
    assert.equal(createSupportTicketSchema.safeParse({ ...base, description: "short" }).success, false);
    assert.equal(createSupportTicketSchema.safeParse({ ...base, description: "a".repeat(3001) }).success, false);
  });

  test("only accepts in-app page paths, never URLs or query strings", () => {
    assert.equal(createSupportTicketSchema.safeParse({ ...base, pagePath: "/student/orders" }).success, true);
    assert.equal(createSupportTicketSchema.safeParse({ ...base, pagePath: "https://evil.example" }).success, false);
    assert.equal(createSupportTicketSchema.safeParse({ ...base, pagePath: "/student/orders?token=abc" }).success, false);
    assert.equal(createSupportTicketSchema.safeParse({ ...base, pagePath: "//evil.example" }).success, false);
  });

  test("relatedOrderId must be a uuid", () => {
    assert.equal(createSupportTicketSchema.safeParse({ ...base, relatedOrderId: "1 OR 1=1" }).success, false);
  });

  test("strips control characters from stored text", () => {
    const r = supportReplySchema.parse({ message: "hello\u001b[31m red\u0000" });
    assert.equal(r.message, "hello[31m red");
  });

  test("admin update needs at least one field", () => {
    assert.equal(adminSupportUpdateSchema.safeParse({}).success, false);
    assert.equal(adminSupportUpdateSchema.safeParse({ status: "resolved" }).success, true);
  });
});

describe("support priority", () => {
  test("money and meal-access problems are high priority", () => {
    assert.equal(priorityFor("payment_issues"), "high");
    assert.equal(priorityFor("refund_or_transaction"), "high");
    assert.equal(priorityFor("qr_meal_pass_issues"), "high");
    assert.equal(priorityFor("general_inquiries"), "medium");
    assert.equal(priorityFor("bug_report"), "medium");
  });
});

describe("support routes are protected", () => {
  let server: http.Server;
  let base: string;
  before(async () => {
    server = http.createServer(createApp());
    await new Promise<void>((r) => server.listen(0, r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => new Promise<void>((r) => server.close(() => r())));

  for (const [method, path] of [
    ["GET", "/api/support/tickets"],
    ["POST", "/api/support/tickets"],
    ["GET", "/api/admin/support/tickets"],
    ["PATCH", "/api/admin/support/tickets/00000000-0000-0000-0000-000000000000"],
  ] as const) {
    test(`${method} ${path} without a token is 401`, async () => {
      const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : "{}" });
      assert.equal(res.status, 401);
    });
  }
});

describe("public voting input is bounded", () => {
  let server: http.Server;
  let base: string;
  before(async () => {
    server = http.createServer(createApp());
    await new Promise<void>((r) => server.listen(0, r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => new Promise<void>((r) => server.close(() => r())));

  const vote = { phone: "+254700000000", voterName: "A Student", email: "a@example.com", hotelId: "00000000-0000-0000-0000-000000000000" };

  test("rejects a non-image profile picture before touching the database", async () => {
    const res = await fetch(`${base}/api/voting/cast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...vote, profilePicture: "javascript:alert(1)" }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "INVALID_PHOTO");
  });

  test("rejects an oversized profile picture", async () => {
    const res = await fetch(`${base}/api/voting/cast`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...vote, profilePicture: "data:image/jpeg;base64," + "A".repeat(250_000) }),
    });
    assert.equal(res.status, 400);
  });
});
